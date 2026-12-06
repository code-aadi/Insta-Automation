import { Account } from "../models/account.model.js";
import { User } from "../models/user.model.js";
import { CommentRule, CommentEvent } from "../models/comment.model.js";
import { decrypt } from "../helper/crypto.js";
import { matchKeywordRule } from "../helper/matchKeywordRule.js";
import {
  getInstagramProfile,
  sendInstagramMessage,
  sendInstagramButtons,
} from "./instagram.service.js";
import { enqueue } from "./queue.service.js";

const ACCESS_PREFIX = "CMT:";
const EXPIRY_MS = 7 * 24 * 60 * 60 * 1000;
const MAX_GATE_ATTEMPTS = 5;

function findMatchingRule(rules, text, mediaId) {
  const scoped = rules.filter(
    (r) => r.isActive !== false &&
      (r.targetMode === "all" || (r.mediaIds || []).map(String).includes(String(mediaId)))
  );
  for (const rule of scoped) {
    if (rule.matchAll) return rule;
    if (matchKeywordRule(text, [rule])) return rule;
  }
  return null;
}

async function loadAccount(botIgId) {
  const account = await Account.findOne({ botIgId })
    .select("+accessToken username settings.isActive").lean();
  if (!account || !account.settings?.isActive) return null;
  return account;
}

// ---------- STAGE 1: queued (Private Reply API — rate limited) ----------
export async function handleCommentEvent(botIgId, value, timestamp) {
const commentId = String(value?.id || "");
  const fromId = String(value?.from?.id || "");
  const fromUsername = value?.from?.username || "";
  const mediaId = String(value?.media?.id || "");
  const text = String(value?.text || "");

  if (!commentId || !fromId || fromId === String(botIgId)) return;

  // 🔧 FIX: Instagram timestamp seconds mein aata hai, ms mein convert karo
  const tsMs = timestamp 
    ? (Number(timestamp) > 1e12 ? Number(timestamp) : Number(timestamp) * 1000) 
    : Date.now();
  const commentAt = new Date(tsMs);

  if (Date.now() - commentAt.getTime() > EXPIRY_MS) {
    console.log("[Comment] ignored — comment older than 7 days");
    return;
  }

  const account = await loadAccount(botIgId);
  if (!account) return;

  const rules = await CommentRule.find({ botIgId }).sort({ order: 1, createdAt: 1 }).lean();
  const rule = findMatchingRule(rules, text, mediaId);
  if (!rule) return;

  let event;
  try {
    event = await CommentEvent.create({
      botIgId, commentId, mediaId,
      ruleId: String(rule._id), ruleName: rule.name,
      fromId, fromUsername, text,
      stage: "matched", timestamp: commentAt,
    });
  } catch (error) {
    if (error.code === 11000) return;
    console.error("[Comment] store error:", error.message);
    return;
  }

  await CommentRule.updateOne({ _id: rule._id }, { $inc: { "stats.matched": 1 } });

 const isFollowGateOn = rule.followGate?.enabled === true;

 
  const dmText = isFollowGateOn ? rule.privateReply.text : rule.reward.text;

  
  const rawButtons = isFollowGateOn
    ? (rule.privateReply?.buttons?.length
        ? rule.privateReply.buttons
        : [{ type: "postback", title: "Send me access", payload: "SEND_ACCESS" }])
    : (rule.reward?.buttons || []);
  const buttons = rawButtons.map((b) =>
    b.type === "postback" ? { ...b, payload: `${ACCESS_PREFIX}${rule._id}:access` } : b
  );

  let publicText = null;
  const pr = rule.publicReply;
  if (pr?.enabled !== false) {
    const pool = (pr?.replies || []).map((s) => String(s).trim()).filter(Boolean);
    if (pool.length > 0) {
      const index = Number(rule.publicReplyCursor || 0) % pool.length;
      publicText = pool[index];
      await CommentRule.updateOne(
        { _id: rule._id },
        { $set: { publicReplyCursor: (index + 1) % pool.length } }
      );
    }
  }

  const delayMs = Math.max(0, Number(rule.replyDelaySeconds || 0)) * 1000;

 await enqueue({
    botIgId,
    kind: "private_reply",
    commentAt,
    delayMs,
    dedupeKey: `pr:${commentId}`,
    payload: { commentId, text: dmText, buttons, publicText }, // <--- dmText use kiya
    effects: {
      eventId: String(event._id),
      ruleId: String(rule._id),
      eventSet: { stage: isFollowGateOn ? "private_replied" : "delivered" },
      eventNow: isFollowGateOn ? ["privateReplyAt"] : ["privateReplyAt", "deliveredAt"],
      ruleInc: isFollowGateOn
        ? { "stats.replied": 1 }
        : { "stats.replied": 1, "stats.delivered": 1 },
    },
  });

  console.log(`[Comment] queued → @${fromUsername || fromId} · ${rule.name}`);
}

// ---------- STAGE 2/3: instant (Messaging API — 24h window open) ----------
export async function handleCommentPostback(botIgId, userId, payload) {
  const ruleId = String(payload || "").split(":")[1];
  if (!ruleId) return;

  const account = await loadAccount(botIgId);
  if (!account) return;

  const rule = await CommentRule.findOne({ _id: ruleId, botIgId }).lean();
  if (!rule) return;

  const event = await CommentEvent.findOne({ botIgId, fromId: userId, ruleId })
    .sort({ timestamp: -1 }).lean();

  const commentAt = event?.timestamp ? new Date(event.timestamp) : null;
  if (commentAt && Date.now() - commentAt.getTime() > EXPIRY_MS) {
    if (event) await CommentEvent.updateOne({ _id: event._id }, { $set: { stage: "expired" } });
    console.log("[Comment] postback ignored — comment older than 7 days");
    return;
  }

  const credentials = { botIgId, accessToken: decrypt(account.accessToken) };

  let profile = null;
  try {
    profile = await getInstagramProfile(credentials, userId);
    await User.findOneAndUpdate(
      { botIgId, instagramId: userId },
      { $set: { ...profile, lastMessageAt: new Date() }, $setOnInsert: { firstMessageAt: new Date() } },
      { upsert: true, new: true, runValidators: true }
    );
  } catch (error) {
    console.error("[Comment] profile fetch:", error.message);
  }

  const eventId = event?._id;
 const bypassGate = (event?.denyCount || 0) >= MAX_GATE_ATTEMPTS;
  // ---- FOLLOWING → reward link, turant ----
  if (profile?.isFollowing || bypassGate) {
    if (event?.stage === "delivered") {
      console.log(`[Comment] reward already delivered → ${userId}, skip duplicate tap`);
      return;
    }

    const buttons = rule.reward?.buttons || [];
    try {
      if (buttons.length) {
        await sendInstagramButtons(credentials, userId, rule.reward.text, buttons);
      } else {
        await sendInstagramMessage(credentials, userId, rule.reward.text);
      }
      if (eventId) {
        await CommentEvent.updateOne({ _id: eventId }, {
          $set: { stage: "delivered", confirmAt: new Date(), deliveredAt: new Date() },
        });
      }
      await CommentRule.updateOne({ _id: rule._id }, { $inc: { "stats.delivered": 1 } });
      console.log(`[Comment] ✅ reward sent instantly → ${userId} · ${rule.name}`);
    } catch (error) {
      console.error(`[Comment] reward send failed (user can tap again): ${error.message}`);
    }
    return;
  }

  

  const profileUrl = rule.followGate?.profileUrl ||
    (account.username ? `https://www.instagram.com/${account.username}/` : "");

  try {
    await sendInstagramButtons(credentials, userId, rule.followGate.text, [
      { type: "web_url", title: "Visit Profile", url: profileUrl },
      { type: "postback", title: "I am following ✅", payload: `${ACCESS_PREFIX}${rule._id}:follow` },
    ]);
    if (eventId) {
      await CommentEvent.updateOne({ _id: eventId }, {
        $set: { stage: "awaiting_follow", confirmAt: new Date(), lastGateAt: new Date() },
        $inc: { denyCount: 1 },
      });
    }
    console.log(`[Comment] ⛔ gate sent instantly → ${userId}`);
  } catch (error) {
    console.error(`[Comment] gate send failed (user can tap again): ${error.message}`);
  }
}

export const isCommentPayload = (payload) => String(payload || "").startsWith(ACCESS_PREFIX);