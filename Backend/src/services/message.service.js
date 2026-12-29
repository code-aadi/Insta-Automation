import {
  sendInstagramMessage,
  sendInstagramButtons,
  sendTypingIndicator,
  getInstagramProfile,
  markAsSeen,
} from "./instagram.service.js";
import { User } from "../models/user.model.js";
import { Message } from "../models/message.model.js";
import { Account } from "../models/account.model.js";
import { retryDatabaseUpdate } from "../helper/retry.js";
import { getConversationHistory } from "./conversation.service.js";
import { getReply } from "./ai.service.js";
import { generateConversationId } from "../helper/conversationId.js";
import { scheduleReply, scheduleSeen } from "../helper/scheduleReply.js";
import { checkRateLimit } from "../helper/checkRateLimit.js";
import { decrypt } from "../helper/crypto.js";
import { matchKeywordRule } from "../helper/matchKeywordRule.js";
import { isBotMid } from "../helper/manualReplyMemory.js";
import { sanitizeEmojiSpam } from "../helper/textSanitizer.js";

const fallbackCooldown = new Map(); 
const FALLBACK_COOLDOWN_MS = 60 * 60 * 1000; 
const MAX_COOLDOWN_ENTRIES = 10000;
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
function canSendFallback(botIgId, senderId) {
  const key = `${botIgId}:${senderId}`;
  const now = Date.now();
  const lastSent = fallbackCooldown.get(key) || 0;

  if (now - lastSent < FALLBACK_COOLDOWN_MS) {
    return false; 
  }

  
  if (lastSent) fallbackCooldown.delete(key);

  
  if (fallbackCooldown.size >= MAX_COOLDOWN_ENTRIES) {
    const oldestKey = fallbackCooldown.keys().next().value;
    if (oldestKey) fallbackCooldown.delete(oldestKey);
  }

  fallbackCooldown.set(key, now);
  return true;
}


export async function handleIncomingMessage(
  botIgId,
  senderId,
  incomingMessage,
  messageId,
  messageTimeStamp
) {
  const account = await Account.findOne({ botIgId })
    .select("+accessToken settings.isDmEnable settings.replyDelaySeconds settings.markAsSeen settings.naturalDelay")
    .lean();

  if (!account) return;
if (account.settings.isDmEnable === false) {
    console.log(`[DM] ⏸️ Ignored: Global DM automation is OFF for bot ${botIgId}`);
    return; 
  }
  const conversationId = generateConversationId(senderId, botIgId);
  const messageDate = new Date(messageTimeStamp || Date.now());

  // 1. Incoming message HAMESHA save (bot paused ho tab bhi)
  try {
    await Message.create({
      botIgId,
      conversationId,
      senderId,
      recipientId: botIgId,
      messageId,
      direction: "incoming",
      text: incomingMessage,
      messageType: "text",
      status: "received",
      timestamp: messageDate,
    });
  } catch (error) {
    if (error.code === 11000) return; // Meta duplicate event
    console.error("Error in storing message:", error.message);
    return;
  }

  let accessToken;
  try {
    accessToken = decrypt(account.accessToken);
  } catch (error) {
    console.error("Token decrypt error:", error.message);
  }

  // 2. Lead ensure (naya ho toh profile bhi)
  await ensureLead(botIgId, senderId, messageDate, accessToken);


  // 4. Rate limit
  const key = `${botIgId}_${senderId}`;
  const { limited, shouldWarn } = checkRateLimit(key);

  if (limited) {
    if (shouldWarn) {
      await sendSystemMessage(
        { botIgId, accessToken },
        senderId,
        conversationId,
        "Arre arre, thoda dheere bhai! 😄 Ek-ek karke bolo, main kahin nahi ja raha."
      );
    }
    return;
  }

    const baseDelay = account.settings?.replyDelaySeconds ?? 3;
  let finalDelaySeconds = baseDelay;

  // Agar naturalDelay ON hai, to incomingMessage ki length se reading time jodein
  if (account.settings?.naturalDelay && incomingMessage) {
    const jitter = Math.random() * 0.8;
    const readingExtraSec = Math.min(12, Math.max(2, Math.ceil(incomingMessage.length / 20))) + jitter;
    finalDelaySeconds = baseDelay + readingExtraSec;
  }

  // Seen schedule karein (debounced)
  if (account.settings?.markAsSeen !== false && accessToken) {
  let seenDelaySec;

  if (account.settings?.naturalDelay) {
    const seenJitter = (Math.random() - 0.5) * 1;
    seenDelaySec = Math.max(1, baseDelay + seenJitter);
  } else {
    seenDelaySec = Math.max(1, finalDelaySeconds - 2);
  }

  scheduleSeen(
    key,
    () => markAsSeen({ botIgId, accessToken }, senderId),
    seenDelaySec
  );
}


  scheduleReply(
    key,
    () => processReply(botIgId, senderId, conversationId),
    finalDelaySeconds
  );
}

function getLatestIncomingText(history = []) {
  const texts = [];
  for (let i = history.length - 1; i >= 0; i--) {
    if (history[i].direction === "incoming" && history[i].text) {
      texts.unshift(history[i].text);
    } else {
      break;
    }
  }
  return texts.join(" ");
}
/**
 * Lead ensure karta hai. Naya lead ho toh profile bhi fetch kar leta hai,
 * taaki bot paused hone par bhi inbox mein naam/username dikhe.
 */
async function ensureLead(botIgId, senderId, messageDate, accessToken) {
  let isNewLead = false;

  try {
    const existing = await User.findOne({ botIgId, instagramId: senderId })
      .select("_id")
      .lean();
    isNewLead = !existing;

    await User.findOneAndUpdate(
      { botIgId, instagramId: senderId },
      {
        $set: { lastMessageAt: messageDate },
        $setOnInsert: { firstMessageAt: messageDate },
      },
      { upsert: true, new: true, runValidators: true }
    );
  } catch (error) {
    console.error("Lead upsert error:", error.message);
    return;
  }

  if (!isNewLead) return;

  try {
    const instaProfile = await getInstagramProfile(
      { botIgId, accessToken },
      senderId
    );
    await User.updateOne(
      { botIgId, instagramId: senderId },
      { $set: instaProfile }
    );
  } catch (error) {
    console.error("New lead profile fetch error:", error.message);
  }
}


async function sendSystemMessage(credentials, senderId, conversationId, text, buttons = []) {
  const { botIgId } = credentials;

  let doc;
  try {
    doc = await Message.create({
      botIgId,
      conversationId,
      senderId: botIgId,
      recipientId: senderId,
      text,
      direction: "outgoing",
      messageType: "text",
      status: "pending",
      replySource: "system",
      ...(buttons.length ? { buttons } : {}),
      timestamp: new Date(),
    });
  } catch (error) {
    console.error("System message store error:", error.message);
    return false;
  }

  let sentData;
  try {
    sentData = buttons.length
      ? await sendInstagramButtons(credentials, senderId, text, buttons)
      : await sendInstagramMessage(credentials, senderId, text);
  } catch (error) {
    await retryDatabaseUpdate(() =>
      Message.findByIdAndUpdate(doc._id, {
        $set: { status: error.deliveryStatus || "unknown" },
      })
    );
    console.error("System message send error:", error.message);
    return false;
  }

  await retryDatabaseUpdate(() =>
    Message.findByIdAndUpdate(doc._id, {
      $set: {
        status: "sent",
        ...(sentData.message_id ? { messageId: sentData.message_id } : {}),
      },
    })
  );

  return true;
}

/**
 * Profile fetch + lead update. API fail ho toh DB ka cached data return karta hai.
 */
async function refreshLeadProfile(botIgId, senderId, accessToken) {
  try {
    const instaProfile = await getInstagramProfile(
      { botIgId, accessToken },
      senderId
    );
    return await User.findOneAndUpdate(
      { botIgId, instagramId: senderId },
      { $set: { ...instaProfile } },
      { upsert: true, new: true, runValidators: true }
    );
  } catch (error) {
    console.error("Profile error:", error.message);
    return await User.findOne({ botIgId, instagramId: senderId }).lean();
  }
}

/**
 * FOLLOW GATE — shared by processReply aur handleMediaMessage.
 * return true  = gate band, aage koi reply NAHI bhejna
 * return false = gate pass, normal reply bhejo
 */
async function checkFollowGate({
  account,
  credentials,
  senderId,
  conversationId,
  userDetails,
}) {
  if (!account.settings?.requireFollow) return false;
  if (!userDetails) return false; // koi data nahi -> reply allow
  if (userDetails.isFollowing) return false; // follower -> allow

  const { botIgId } = credentials;

  const cooldownHours = account.settings?.followReminderCooldownHours ?? 24;
  const cooldownMs = cooldownHours * 60 * 60 * 1000;
  const lastSent = userDetails.lastFollowReminderAt
    ? new Date(userDetails.lastFollowReminderAt).getTime()
    : 0;

  // Cooldown chal raha hai -> chup raho, par gate band hi rahega
  if (Date.now() - lastSent < cooldownMs) return true;

  const followMsg =
    account.settings.followMessage || "Please follow first then we talk! 😊";

    // Custom buttons nahi hain -> ek-tap Follow button auto bana do
  const followButtons = account.settings?.followButtons?.length
    ? account.settings.followButtons
    : account.username
      ? [
          {
            type: "web_url",
            title: "Follow Us",
            url: `https://www.instagram.com/${account.username}/`,
          },
        ]
      : [];

  const sent = await sendSystemMessage(
    credentials,
    senderId,
    conversationId,
    followMsg,
    followButtons
  );

  // Cooldown timer sirf successful send par start
  if (sent) {
    try {
      await User.updateOne(
        { botIgId, instagramId: senderId },
        { $set: { lastFollowReminderAt: new Date() } }
      );
    } catch (error) {
      console.error("Follow cooldown update error:", error.message);
    }
  }

  return true; // send fail ho toh bhi gate band (fail-open fix)
}

async function processReply(botIgId, senderId, conversationId) {
  let credentials;
  let typingOn = false;
  try {
    // ---------- 1. Client config fetch ----------
    const account = await Account.findOne({ botIgId })
      .select("+accessToken +aiProviders.apiKey")
      .lean();
    if (!account || !account.settings?.isDmEnable) return;
    
    const leadState = await User.findOne({ botIgId, instagramId: senderId })
      .select("botEnabled pausedUntil")
      .lean();
      
    const isAutoPaused = leadState?.pausedUntil && new Date(leadState.pausedUntil) > new Date();

    if (leadState?.botEnabled === false || isAutoPaused) {
      console.log(`[DM] ⏸️ Bot paused for user ${senderId}` + 
        (isAutoPaused ? ` until ${new Date(leadState.pausedUntil).toLocaleTimeString()}` : " (Manual OFF)"));
      return;
    }

    if (leadState?.pausedUntil) {
      User.updateOne({ botIgId, instagramId: senderId }, { $set: { pausedUntil: null } }).catch(() => {});
    }

    credentials = { botIgId, accessToken: decrypt(account.accessToken) };

    // ---------- 2. Chat history ----------
    let history = [];
    try {
      history = await getConversationHistory(senderId, botIgId);
    } catch (error) {
      console.error("Error in getting conversation history:", error.message);
    }

    // ---------- 3. User profile + FOLLOW GATE ----------
    const userDetails = await refreshLeadProfile(botIgId, senderId, credentials.accessToken);
    const blocked = await checkFollowGate({ account, credentials, senderId, conversationId, userDetails });
    if (blocked) return;

    // ---------- 4. Reply decide (Rules / AI / Hybrid) ----------
    const botMode = account.settings?.botMode || "hybrid";
    const latestText = getLatestIncomingText(history);

    let reply = null;
    let replySource = "rule";
    let aiMeta = undefined;
    let matchedRule = null;

    if (botMode === "rules" || botMode === "hybrid") {
      matchedRule = matchKeywordRule(latestText, account.keywordRules);
      reply = matchedRule?.reply || null;
    }

    if (!reply) {
      if (botMode === "rules") {
        const noMatchReply = account.settings?.noMatchReply?.trim();
        if (!noMatchReply) return; 
        reply = noMatchReply;
        replySource = "fallback";
      } else {
        const customFallback = (account.settings?.fallbackMessage || "").trim();

        try {
          await sendTypingIndicator(credentials, senderId, "typing_on");
          typingOn = true;
        } catch (error) {
          console.error("Typing ON Error:", error.message);
        }

        const filteredUserDetails = {
          name: userDetails?.name || userDetails?.username || null,
          username: userDetails?.username || null
        };

        const aiProviders = (account.aiProviders || [])
          .filter((p) => p.isActive !== false && p.apiKey)
          .map((p) => {
            try { return { ...p, apiKey: decrypt(p.apiKey) }; } 
            catch (err) { console.error("Provider API key decrypt error:", err.message); return null; }
          })
          .filter(Boolean);

        const handleAiFallback = async () => {
          if (!customFallback || !canSendFallback(account.botIgId, senderId)) {
            if (typingOn) await sendTypingIndicator(credentials, senderId, "typing_off").catch(() => {});
            return false;
          }
          reply = customFallback;
          replySource = "fallback";
          return true;
        };

        try {
          const aiResult = await getReply({
            userDetails: filteredUserDetails,
            businessInfo: account.businessInfo,
            history,
            aiProviders,
            fallbackMessage: customFallback,
            naturalBubbles: Boolean(account.settings?.naturalBubbles)
          });
          if (aiResult.isFallback) {
            const ok = await handleAiFallback();
            if (!ok) return;
          } else {
            reply = sanitizeEmojiSpam(aiResult.text);
            replySource = "ai";
            aiMeta = {
              provider: aiResult.modelUsed ? aiResult.modelUsed.split(" ")[0] : null,
              model: aiResult.modelUsed,
              promptTokens: aiResult.usage?.promptTokens || 0,
              completionTokens: aiResult.usage?.completionTokens || 0,
              totalTokens: aiResult.usage?.totalTokens || 0,
              isFallback: aiResult.isFallback,
              totalLatencyMs: aiResult.attempts?.reduce((sum, a) => sum + (a.latencyMs || 0), 0) || 0,
              attempts: aiResult.attempts || [],
            };
          }
        } catch (error) {
          console.error("AI reply error:", error);
          const ok = await handleAiFallback();
          if (!ok) return;
        }
      }
    }

    // ------------------------------------------
    // 5. Bubble Splitting Logic
    const useBubbles = replySource === "ai" && account.settings?.naturalBubbles && !matchedRule?.buttons?.length;
    const rawParts = useBubbles
      ? reply.split("|||").map((part) => part.trim()).filter(Boolean).slice(0, 3)
      : [reply];

    const bubbles = rawParts.length > 1 && reply.replaceAll("|||", "").trim().length < 60
      ? [rawParts.join(" ")]
      : rawParts;

    if (typeof reply !== "string" || !reply.trim()) {
      console.error("Empty reply. Skipping message creation.");
      return;
    }

    // ---------- 6. SINGLE DB Save (Source of Truth) ----------
    let outgoingMessage;
    try {
      outgoingMessage = await Message.create({
        botIgId,
        conversationId,
        senderId: botIgId,
        recipientId: senderId,
        text: reply, // Poora original text save ho raha hai
        direction: "outgoing",
        status: "pending",
        messageType: "text",
        replySource,
        ...(matchedRule?.buttons?.length ? { buttons: matchedRule.buttons } : {}),
        ...(aiMeta ? { aiMeta } : {}),
        timestamp: new Date(),
      });
    } catch (error) {
      console.error("Error storing outgoing message:", error.message);
      return;
    }

    // ---------- 7. Loop to Send Bubbles to Instagram ----------
    let sentCount = 0;
    for (let i = 0; i < bubbles.length; i++) {
      const bubbleText = bubbles[i];
  
      // Step A: Typing ON
      try {
        await sendTypingIndicator(credentials, senderId, "typing_on");
        typingOn = true;
      } catch (error) {
        console.error("Typing ON Error:", error.message);
      }

      // Step B: Realistic Delay
      const jitter = Math.floor(Math.random() * 400);
      const baseDelay = Math.min(2500, Math.max(800, bubbleText.length * 15 + jitter));
      const finalDelay = i === 0 ? baseDelay : baseDelay + 1200; // Extra "thinking" time for subsequent bubbles
      await sleep(finalDelay);

      // Step C: Send to Instagram 
      // (Note: rememberBotMid already called inside instagramRequest wrapper, so no need to call it here!)
      let upcomingData;
      try {
        upcomingData = (i === 0 && matchedRule?.buttons?.length)
          ? await sendInstagramButtons(credentials, senderId, bubbleText, matchedRule.buttons)
          : await sendInstagramMessage(credentials, senderId, bubbleText);
        
        sentCount++;

      } catch (error) {
        // Step D: Handle Send Failure
        const finalStatus = error.deliveryStatus === "unknown" ? "unknown" : (sentCount > 0 ? "partial" : "failed");
        
        await retryDatabaseUpdate(() =>
          Message.findByIdAndUpdate(outgoingMessage._id, { $set: { status: finalStatus } }, { runValidators: true })
        ).catch(err => console.error("DB update failed:", err));
        
        console.error("Instagram sending error:", error.message);
        return; // Exit early, don't send remaining bubbles
      }

      // Small gap between consecutive bubbles to avoid spam triggers
      if (i < bubbles.length - 1) {
        await sleep(500);
      }
    }

    // ---------- 8. Final Success Update ----------
    await retryDatabaseUpdate(() =>
      Message.findByIdAndUpdate(outgoingMessage._id, { $set: { status: "sent" } }, { runValidators: true })
    ).catch(err => console.error("MongoDB final update failed:", err));

  } catch (error) {
    console.error("Message Service Error:", error);
  } finally {
    // Cleanup: Ensure typing indicator is turned off if something broke
    if (typingOn && credentials) {
      try {
        await sendTypingIndicator(credentials, senderId, "typing_off");
      } catch (error) {
        console.error("Typing OFF Error:", error.message);
      }
    }
  }
}

const MEDIA_COOLDOWN_MS = 5 * 60 * 1000; // 5 minutes cooldown
const lastMediaReply = new Map();

export async function handleMediaMessage(
  botIgId,
  senderId,
  mediaType,
  messageId,
  messageTimeStamp
) {
  const account = await Account.findOne({ botIgId })
    .select("+accessToken settings")
    .lean();

  if (!account) return;

  const conversationId = generateConversationId(senderId, botIgId);
  const messageDate = new Date(messageTimeStamp || Date.now());
  const type = mediaType || "default";
  const isStoryMention = type === "story_mention";

  // 1. Incoming media HAMESHA save (messageId se dedupe)
  try {
    await Message.create({
      botIgId,
      conversationId,
      senderId,
      recipientId: botIgId,
      messageId,
      direction: "incoming",
      text: "",
      messageType: type,
      status: "received",
      timestamp: messageDate,
    });
  } catch (error) {
    if (error.code === 11000) return;
    console.error("Error storing media message:", error.message);
    return;
  }

  let accessToken;
  try {
    accessToken = decrypt(account.accessToken);
  } catch (error) {
    console.error("Token decrypt error:", error.message);
  }

  const credentials = { botIgId, accessToken };

 
  await ensureLead(botIgId, senderId, messageDate, accessToken);

 
  if (!account.settings?.isDmEnable) return;
const leadState = await User.findOne({ botIgId, instagramId: senderId })
    .select("botEnabled")
    .lean();
  if (leadState?.botEnabled === false) return;
  
  const rawReply = isStoryMention
    ? account.settings?.storyMentionReply
    : account.settings?.mediaReply;

  const reply = (rawReply || "").trim();
  if (!reply) return; 

  
  const key = `${botIgId}_${senderId}_${isStoryMention ? "story" : "media"}`;
  const last = lastMediaReply.get(key) || 0;
  if (Date.now() - last < MEDIA_COOLDOWN_MS) return;

  lastMediaReply.set(key, Date.now());
  setTimeout(() => lastMediaReply.delete(key), MEDIA_COOLDOWN_MS).unref();

  if (!isStoryMention) {
    let userDetails = await User.findOne({ botIgId, instagramId: senderId }).lean();
    if (account.settings?.requireFollow) {
      userDetails = await refreshLeadProfile(botIgId, senderId, accessToken);
    }

    const blocked = await checkFollowGate({
      account,
      credentials,
      senderId,
      conversationId,
      userDetails,
    });
    if (blocked) return;
  }

  // 7. Custom reply bhejo + transcript mein save
  await sendSystemMessage(credentials, senderId, conversationId, reply);
}


/**
 * Echo event = bot account se bheja gaya message.
 * - Bot ke apne replies already DB mein hain -> dedupe se skip
 * - Owner ke manual replies (Instagram app se) naye mid ke saath aate hain -> save
 */
export async function handleEchoMessage(botIgId, userId, message, messageId, messageTimeStamp) {
  // 1. Bot ka apna reply hai (Webhook echo) -> Ignore karein
  if (isBotMid(messageId)) {
    console.log("[Echo] Bot message already saved, skipping.");
    return;
  }

  // 2. Sirf Owner ka Manual Reply hi aage process hoga
  const account = await Account.findOne({ botIgId })
    .select("_id settings.autoPauseOnOwnerReply settings.autoPauseHours")
    .lean();
  if (!account) return;

  const text = message?.text || "";
  const attachmentType = message?.attachments?.[0]?.type;

  // Deleted/read jaise events mein kuch record karne layak nahi
  if (!text && !attachmentType) return;

  const conversationId = generateConversationId(userId, botIgId);
  const messageDate = new Date(messageTimeStamp || Date.now());

  try {
    await Message.create({
      botIgId,
      conversationId,
      senderId: botIgId,      // Owner/Bot bhej raha hai
      recipientId: userId,    // User ko ja raha hai
      messageId,
      text,
      direction: "outgoing",
      messageType: attachmentType || "text",
      status: "sent",
      replySource: "manual",
      timestamp: messageDate,
    });
  } catch (error) {
    if (error.code === 11000) return; // Duplicate messageId ignore
    console.error("Echo message store error:", error.message);
    return;
  }

  // 3. Lead update + Auto-Pause Logic
  const userUpdate = { lastMessageAt: messageDate };

  if (account.settings?.autoPauseOnOwnerReply !== false) {
    const existingUser = await User.findOne({ botIgId, instagramId: userId })
      .select("botEnabled")
      .lean();

    // Agar user explicitly "false" (permanently disabled) nahi hai, toh pause karo
    if (existingUser?.botEnabled !== false) {
      const hours = account.settings?.autoPauseHours || 1;
      // Note: Ye existing pausedUntil ko overwrite karke "abhi se +X hours" kar dega, 
      // jo ki owner takeover ke liye standard aur desired behavior hai.
      userUpdate.pausedUntil = new Date(Date.now() + hours * 60 * 60 * 1000);
    }
  }

  try {
    await User.findOneAndUpdate(
      { botIgId, instagramId: userId },
      {
        $set: userUpdate,
        $setOnInsert: { firstMessageAt: messageDate },
      },
      { upsert: true, new: true, runValidators: true }
    );
  } catch (error) {
    console.error("Echo lead update error:", error.message);
  }

  console.log("[Echo] Manual reply recorded & auto-pause checked successfully");
}


export async function handleIceBreakerPostback(botIgId, senderId, payload) {
  console.log(`[IceBreaker] Postback received: ${payload} from ${senderId}`);

  // 1. Account fetch karo (sirf accessToken aur iceBreakers chahiye)
  const account = await Account.findOne({ botIgId })
    .select("+accessToken iceBreakers")
    .lean();

  if (!account || !account.iceBreakers?.length) return;

  // 2. Exact Ice Breaker dhundo jo is payload se match karta ho aur Active ho
  const matchedIB = account.iceBreakers.find(
    (ib) => ib.payload === payload && ib.isActive !== false
  );

  if (!matchedIB) {
    console.warn(`[IceBreaker] Payload matched prefix but not found in DB: ${payload}`);
    return;
  }

  // 3. Token Decrypt karo
  let accessToken;
  try {
    accessToken = decrypt(account.accessToken);
  } catch (error) {
    console.error("[IceBreaker] Token decrypt error:", error.message);
    return;
  }

  const credentials = { botIgId, accessToken };

  // 4. Reply Bhejo (Text + Buttons agar hain to)
  try {
    if (matchedIB.buttons && matchedIB.buttons.length > 0) {
      // Agar user ne buttons set kiye hain
      await sendInstagramButtons(credentials, senderId, matchedIB.autoReply, matchedIB.buttons);
    } else {
      // Sirf Text reply
      await sendInstagramMessage(credentials, senderId, matchedIB.autoReply);
    }
    console.log(`[IceBreaker] Successfully sent reply for: ${matchedIB.question}`);
  } catch (error) {
    console.error("[IceBreaker] Error sending reply:", error.message);
  }
}