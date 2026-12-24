import OpenAI from "openai";
import { buildSystemPrompt } from "../config/prompt.js";
import { filterChatModels } from "../helper/filterChatModels.js";

const DEFAULT_FALLBACK_MESSAGE =
  "Thanks for your message! Hum jaldi aapko reply karenge.";

// 🆕 Ye regex file ke TOP par add karo (getReply se pehle)
const LEAKED_THINKING_REGEX =
  /^\s*(here'?s a thinking process|thinking process:|let me (think|analyze|reason)|\*\*analyze|\d+\.\s+\*\*analyze)/i;

export const KNOWN_PROVIDERS = {
  groq: {
    baseURL: "https://api.groq.com/openai/v1",
    defaultModels: [
      "openai/gpt-oss-120b",
      "openai/gpt-oss-20b",
      "qwen/qwen3.8-27b",
    ],
  },
  gemini: {
    baseURL: "https://generativelanguage.googleapis.com/v1beta/openai/",
    defaultModels: ["gemini-3.1-flash-lite", "gemini-3.5-flash"],
  },
  openai: {
    baseURL: "https://api.openai.com/v1",
    defaultModels: ["gpt-4o-mini"],
  },
  openrouter: {
    baseURL: "https://openrouter.ai/api/v1",
    defaultModels: ["openai/gpt-4o-mini"],
  },
};

const clientCache = new Map();

function getClient(baseURL, apiKey) {
  const cacheKey = `${baseURL}:${apiKey}`;
  if (clientCache.has(cacheKey)) {
    return clientCache.get(cacheKey);
  }

  if (clientCache.size > 200) {
    clientCache.clear();
  }

  const client = new OpenAI({
    baseURL,
    apiKey,
    timeout: 15000,
    maxRetries: 0,
  });

  clientCache.set(cacheKey, client);
  return client;
}

function buildPipeline(aiProviders = []) {
  const pipeline = [];

  for (const item of aiProviders) {
    if (item.isActive === false || !item.apiKey) continue;

    const providerKey = item.provider?.toLowerCase();
    const known = KNOWN_PROVIDERS[providerKey];

    const baseURL = item.baseURL || known?.baseURL;
    const models =
      item.models?.length > 0 ? item.models : known?.defaultModels || [];

    if (!baseURL || models.length === 0) continue;

    const client = getClient(baseURL, item.apiKey);

    for (const model of models) {
      pipeline.push({
        key: `${baseURL}:${model}`,
        name: `${providerKey || "custom"} (${model})`,
        client,
        model,
      });
    }
  }

  return pipeline;
}

const buildMessages = ({ history = [], userDetails, businessInfo, naturalBubbles }) => {
  return [
    { role: "system", content: buildSystemPrompt({ businessInfo, userDetails, naturalBubbles }) },
    ...history
      .filter((message) => message.text)
      .map((message) => ({
        role: message.direction === "incoming" ? "user" : "assistant",
        content: message.text,
      })),
  ];
};

const modelHealth = new Map();

const COOLDOWN_BY_STATUS = {
  404: 60 * 60 * 1000,
  400: 30 * 60 * 1000,
  401: 30 * 60 * 1000,
  403: 30 * 60 * 1000,
  429: 60 * 1000,
  500: 60 * 1000,
  502: 60 * 1000,
  503: 2 * 60 * 1000,
  504: 60 * 1000,
};

function isModelCooling(key) {
  const rec = modelHealth.get(key);
  if (!rec) return false;
  if (Date.now() >= rec.until) {
    modelHealth.delete(key);
    return false;
  }
  return true;
}

function markModelFailed(key, status) {
  const ms = COOLDOWN_BY_STATUS[status] || 0;
  if (!ms) return;
  modelHealth.set(key, { until: Date.now() + ms, status });
}

function markModelHealthy(key) {
  modelHealth.delete(key);
}

setInterval(() => {
  const now = Date.now();
  for (const [k, rec] of modelHealth) {
    if (now >= rec.until) modelHealth.delete(k);
  }
}, 10 * 60 * 1000).unref();

// Empty reply tracker
const emptyReplyCount = new Map();


function markEmptyReply(key) {
  const count = (emptyReplyCount.get(key) || 0) + 1;
  if (count >= 3) {
    emptyReplyCount.delete(key); // Cooldown lagne par counter reset
    modelHealth.set(key, { until: Date.now() + 5 * 60 * 1000, status: "EMPTY" });
    console.log(`[AI] Model ${key} marked unhealthy: 3 consecutive empty replies`);
  } else {
    emptyReplyCount.set(key, count);
  }
}

function markReplyHealthy(key) {
  emptyReplyCount.delete(key);
  modelHealth.delete(key);
}

function sanitizeForInstagram(text = "") {
  let cleaned = text
    .replace(/[\u4E00-\u9FFF\u3400-\u4DBF\u3040-\u30FF\uAC00-\uD7AF]+/g, "")
    .replace(/\*\*(.*?)\*\*/g, "$1")
    .replace(/\*(.*?)\*/g, "$1")
    .replace(/__(.*?)__/g, "$1")
    .replace(/^#{1,6}\s+/gm, "")
    .replace(/^\s*[-*•]\s+/gm, "")
    .replace(/[ \t]{2,}/g, " ")
    .replace(/\n{3,}/g, "\n\n")
    .trim();

  if (
    (cleaned.startsWith('"') && cleaned.endsWith('"')) ||
    (cleaned.startsWith("“") && cleaned.endsWith("”"))
  ) {
    cleaned = cleaned.slice(1, -1).trim();
  }

  const quoteCount = (cleaned.match(/["“”]/g) || []).length;
  if (quoteCount % 2 !== 0) {
    cleaned = cleaned.replace(/^["“]+|["”]+$/g, "").trim();
  }

  return cleaned;
}

export const getReply = async ({
  history,
  userDetails,
  businessInfo,
  aiProviders = [],
  fallbackMessage = DEFAULT_FALLBACK_MESSAGE,
  naturalBubbles = false,
}) => {
  const pipeline = buildPipeline(aiProviders);
  const attempts = [];

  if (pipeline.length === 0) {
    console.warn("[AI] No active AI providers/models configured for this account.");
    return { text: fallbackMessage, modelUsed: null, usage: null, isFallback: true, attempts: [] };
  }

  const messages = buildMessages({ history, userDetails, businessInfo , naturalBubbles});

  if (messages.length <= 1) {
    return { text: fallbackMessage, modelUsed: null, usage: null, isFallback: true, attempts: [] };
  }

  const available = pipeline.filter((entry) => !isModelCooling(entry.key));
  const candidates = available.length > 0 ? available : pipeline;

  if (available.length === 0) {
    console.warn("[AI] All models in cooldown — trying anyway");
  } else if (available.length < pipeline.length) {
    console.log(
      `[AI] Skipping ${pipeline.length - available.length} model(s) in cooldown`
    );
  }

  for (const { name, client, model, key } of candidates) {
    const start = Date.now();
    try {
      console.log(`[AI] Trying ${name}...`);

      const isOpenRouter = client.baseURL?.includes("openrouter.ai");
      const isReasoningModel =
        /gpt-oss|qwen3|o1|o3|deepseek-r1|gemini-2\.5|gemini-3/i.test(model);
      const supportsReasoningEffort =
        /gpt-oss|gemini-2\.5|gemini-3/i.test(model);
      const maxTokens = isReasoningModel ? 650 : 220;

      const res = await client.chat.completions.create({
        model,
        messages,
        max_tokens: maxTokens,
        temperature: 0.65,
        ...(isOpenRouter ? { reasoning: { exclude: true } } : {}),
        ...(supportsReasoningEffort ? { reasoning_effort: "low" } : {}),
      });

      const choice = res.choices?.[0];
      const finishReason = choice?.finish_reason;
      const rawContent = choice?.message?.content || "";
      const latencyMs = Date.now() - start;

      let reply = rawContent.replace(/<think>[\s\S]*?<\/think>/gi, "").trim();
      reply = sanitizeForInstagram(reply);

      if (reply && LEAKED_THINKING_REGEX.test(reply)) {
        console.warn(`[AI] ${name} leaked reasoning into content — discarding`);
        attempts.push({
          model: name,
          status: "empty",
          latencyMs,
          reason: "Leaked reasoning in content",
        });
        markEmptyReply(key);
        continue;
      }

      if (!reply) {
        console.warn(
          `[AI] ${name} gave empty reply | finish_reason: ${finishReason} | raw:`,
          JSON.stringify(choice?.message)?.slice(0, 400)
        );
        attempts.push({ model: name, status: "empty", latencyMs, reason: "Empty response" });
        markEmptyReply(key);
        continue;
      }

      markReplyHealthy(key);
      markModelHealthy(key);

      const promptTokens = res.usage?.prompt_tokens || 0;
      const completionTokens = res.usage?.completion_tokens || 0;

      const usage = {
        promptTokens,
        completionTokens,
        totalTokens: res.usage?.total_tokens ?? promptTokens + completionTokens,
      };

      attempts.push({ model: name, status: "success", latencyMs, tokens: usage.totalTokens });

      console.log(
        `[AI] Success from ${name} | tokens: in=${promptTokens}, out=${completionTokens}`
      );

      return {
        text: reply,
        modelUsed: name,
        usage,
        isFallback: false,
        attempts,
      };
    } catch (err) {
      const latencyMs = Date.now() - start;
      attempts.push({
        model: name,
        status: "failed",
        latencyMs,
        reason: err.status ? `HTTP ${err.status}` : (err.message || "Network error"),
        code: err.status || null,
      });
      markModelFailed(key, err.status);
      console.error(`[AI] ${name} failed:`, err.status || "", err.message);
    }
  }

  return { text: fallbackMessage, modelUsed: null, usage: null, isFallback: true, attempts };
};




export const fetchProviderModels = async ({ provider, baseURL, apiKey }) => {
  const url =
    provider === "custom" ? baseURL : KNOWN_PROVIDERS[provider].baseURL;
  const cleanUrl = url.replace(/\/+$/, "");

  const response = await fetch(`${cleanUrl}/models`, {
    headers: { Authorization: `Bearer ${apiKey}` },
    signal: AbortSignal.timeout(15000),
  });

  let apiResponse;
  try {
    apiResponse = await response.json();
  } catch {
    throw new Error(
      `Provider ne invalid response bheja (HTTP ${response.status}). Base URL check karo.`
    );
  }

  if (!response.ok) {
    if (response.status === 401 || response.status === 403) {
      throw new Error("Invalid API key");
    }
    throw new Error(
      apiResponse?.error?.message ||
        `Failed to fetch models (HTTP ${response.status})`
    );
  }

  if (!Array.isArray(apiResponse?.data)) {
    throw new Error("Provider se models list nahi mili — unexpected response");
  }

  return filterChatModels(apiResponse);
};