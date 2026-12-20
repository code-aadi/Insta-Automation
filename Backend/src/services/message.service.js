import {
  sendInstagramMessage,
  sendInstagramButtons,
  sendTypingIndicator,
  getInstagramProfile,
} from "./instagram.service.js";
import { User } from "../models/user.model.js";
import { Message } from "../models/message.model.js";
import { Account } from "../models/account.model.js";
import { retryDatabaseUpdate } from "../helper/retry.js";
import { getConversationHistory } from "./conversation.service.js";
import { getReply } from "./ai.service.js";
import { generateConversationId } from "../helper/conversationId.js";
import { scheduleReply } from "../helper/scheduleReply.js";
import { checkRateLimit } from "../helper/checkRateLimit.js";
import { decrypt } from "../helper/crypto.js";
import { matchKeywordRule } from "../helper/matchKeywordRule.js";
import { isBotMid } from "../helper/manualReplyMemory.js";

const fallbackCooldown = new Map(); 
const FALLBACK_COOLDOWN_MS = 60 * 60 * 1000; 
const MAX_COOLDOWN_ENTRIES = 10000;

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
    .select("+accessToken settings.isDmEnable settings.replyDelaySeconds")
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

  // 5. Debounce + reply queue
  const delaySeconds = account.settings?.replyDelaySeconds ?? 3;
  scheduleReply(
    key,
    () => processReply(botIgId, senderId, conversationId),
    delaySeconds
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
      const isAutoPaused =
  leadState?.pausedUntil && new Date(leadState.pausedUntil) > new Date();

    if (leadState?.botEnabled === false || isAutoPaused) {
       console.log(
    `[DM] ⏸️ Bot paused for user ${senderId}` +
    (isAutoPaused ? ` until ${new Date(leadState.pausedUntil).toLocaleTimeString()}` : " (Manual OFF)")
  );
  return;
    }
    if (leadState?.pausedUntil) {
  User.updateOne(
    { botIgId, instagramId: senderId },
    { $set: { pausedUntil: null } }
  ).catch(() => {});
}

    credentials = {
      botIgId,
      accessToken: decrypt(account.accessToken),
    };

    // ---------- 2. Chat history ----------
    let history = [];
    try {
      history = await getConversationHistory(senderId, botIgId);
    } catch (error) {
      console.error("Error in getting conversation history:", error.message);
    }

       // ---------- 3. User profile + FOLLOW GATE ----------
    const userDetails = await refreshLeadProfile(
      botIgId,
      senderId,
      credentials.accessToken
    );

    const blocked = await checkFollowGate({
      account,
      credentials,
      senderId,
      conversationId,
      userDetails,
    });
    if (blocked) return;

    // ---------- 5. Reply decide (Rules / AI / Hybrid) ----------
    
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
        if (!noMatchReply) return; // chupchap exit
        reply = noMatchReply;
        replySource = "fallback";
      } else {
        const customFallback = (account.settings?.fallbackMessage || "").trim();

        // AI reply banne wala hai -> ab typing_on bhejo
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
            try {
              return { ...p, apiKey: decrypt(p.apiKey) };
            } catch (err) {
              console.error("Provider API key decrypt error:", err.message);
              return null;
            }
          })
          .filter(Boolean);

        const handleAiFallback = async () => {
          if (!customFallback || !canSendFallback(account.botIgId, senderId)) {
            if (typingOn) {
              await sendTypingIndicator(credentials, senderId, "typing_off").catch(() => {});
            }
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
          });

          if (aiResult.isFallback) {
  const ok = await handleAiFallback();
  if (!ok) return;
} else {
  reply = aiResult.text;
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


       // ---------- 6. Outgoing message DB mein save (pending) ----------
    let outgoingMessage;
    try {
      outgoingMessage = await Message.create({
        botIgId,
        conversationId,
        senderId: botIgId,
        recipientId: senderId,
        text: reply,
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

      // ---------- 7. Instagram par reply bhejo ----------
    let upcomingData;
    try {
      upcomingData = matchedRule?.buttons?.length
        ? await sendInstagramButtons(credentials, senderId, reply, matchedRule.buttons)
        : await sendInstagramMessage(credentials, senderId, reply);
    } catch (error) {
      const finalStatus = error.deliveryStatus || "unknown";
      const updated = await retryDatabaseUpdate(() =>
        Message.findByIdAndUpdate(
          outgoingMessage._id,
          { $set: { status: finalStatus } },
          { runValidators: true }
        )
      );
      if (!updated) {
        console.error("Could not update outgoing message status after retries.");
      }
      console.error("Instagram sending error:", error.message);
      return;
    }

    // ---------- 8. Status update ----------
    const updateData = { status: "sent" };
    if (upcomingData.message_id) updateData.messageId = upcomingData.message_id;

    const updated = await retryDatabaseUpdate(() =>
      Message.findByIdAndUpdate(
        outgoingMessage._id,
        { $set: updateData },
        { runValidators: true }
      )
    );

    if (!updated) {
      console.error(
        "Instagram message sent, but MongoDB update failed after retries."
      );
    }
  } catch (error) {
    console.error("Message Service Error:", error);
  } finally {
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
export async function handleEchoMessage(
  botIgId,
  userId,
  message,
  messageId,
  messageTimeStamp
) {
  // 1. Account ke saath settings bhi fetch kar lein (ek hi DB query me kaam ho jayega)
  const account = await Account.findOne({ botIgId })
    .select("_id settings.autoPauseOnOwnerReply settings.autoPauseHours")
    .lean();
  if (!account) return;

  // 2. Check karein ki ye bot ka message tha ya manual
  const sentByBot = isBotMid(messageId);

  const text = message?.text || "";
  const attachmentType = message?.attachments?.[0]?.type;

  // Deleted/read jaise events mein kuch record karne layak nahi
  if (!text && !attachmentType) return;

  const conversationId = generateConversationId(userId, botIgId);
  const messageDate = new Date(messageTimeStamp || Date.now());

  // Safety net: agar echo ka mid aur send-API ka message_id alag format nikle,
  // tab bhi apne bot ka reply do baar save na ho
  if (text) {
    const recent = await Message.findOne({
      conversationId,
      direction: "outgoing",
      text,
      timestamp: { $gte: new Date(messageDate.getTime() - 60 * 1000) },
    })
      .select("_id")
      .lean();
    if (recent) return;
  }

  try {
    await Message.create({
      botIgId,
      conversationId,
      senderId: botIgId,
      recipientId: userId,
      messageId,
      text,
      direction: "outgoing",
      messageType: attachmentType || "text",
      status: "sent",
      replySource: sentByBot ? "system" : "manual", // Agar galti se yahan aaye toh sahi source save hoga
      timestamp: messageDate,
    });
  } catch (error) {
    if (error.code === 11000) return; // bot ka apna reply, pehle se recorded
    console.error("Echo message store error:", error.message);
    return;
  }

  // 3. Lead update + Auto-Pause (Sirf tab jab reply Bot ne NAHI, Owner ne manual bheja ho)
  const userUpdate = { lastMessageAt: messageDate };

 if (!sentByBot && account.settings?.autoPauseOnOwnerReply !== false) {
  const existingUser = await User.findOne({ botIgId, instagramId: userId })
    .select("botEnabled")
    .lean();

  if (existingUser?.botEnabled !== false) {
    const hours = account.settings?.autoPauseHours || 1;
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
  console.log(sentByBot ? "[Echo] Bot reply synced" : "[Echo] Manual reply recorded & auto-pause checked");
}