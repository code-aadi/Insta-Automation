import { config } from "../config/env.js";
import { decrypt } from "../helper/crypto.js";
import { Account } from "../models/account.model.js";
import { CommentRule, CommentEvent } from "../models/comment.model.js";
import { OutboundJob } from "../models/outboundJob.model.js";
import {
  sendPrivateReply,
  sendCommentReply,
} from "./instagram.service.js";

const cfg = config.queue;
const workerId = `${process.pid}-${Math.random().toString(36).slice(2, 8)}`;

let running = false;
let ticking = false;
let cycleTimer = null;
let lastCycleAt = null;
const credCache = new Map();

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// ---------- Enqueue ----------
export async function enqueue({
  botIgId, kind, payload, effects = {}, delayMs = 0, dedupeKey, commentAt, maxAttempts,
}) {
  try {
    return await OutboundJob.create({
      botIgId, kind, payload, effects,
      commentAt: commentAt ? new Date(commentAt) : null,
      runAt: new Date(Date.now() + delayMs),
      maxAttempts: maxAttempts ?? cfg.maxAttempts,
      ...(dedupeKey ? { dedupeKey } : {}),
    });
  } catch (error) {
    if (error.code === 11000) return null;
    console.error("[Queue] enqueue failed:", error.message);
    return null;
  }
}

// ---------- Housekeeping ----------
async function reap() {
  const r = await OutboundJob.updateMany(
    { status: "leased", leaseUntil: { $lt: new Date() } },
    { $set: { status: "queued", runAt: new Date(), workerId: null, leaseUntil: null } }
  );
  if (r.modifiedCount > 0) console.log(`[Queue] recovered ${r.modifiedCount} stale lease(s)`);
}

async function expireOld() {
  const cutoff = new Date(Date.now() - cfg.expiryMs);
  const stale = await OutboundJob.find(
    { status: "queued", commentAt: { $ne: null, $lt: cutoff } },
    { _id: 1, effects: 1 }
  ).limit(500).lean();

  if (stale.length === 0) return;

  await OutboundJob.updateMany(
    { _id: { $in: stale.map((j) => j._id) } },
    { $set: { status: "expired", completedAt: new Date(), lastError: "Comment older than 7 days" } }
  );
  const eventIds = stale.map((j) => j.effects?.eventId).filter(Boolean);
  if (eventIds.length) {
    await CommentEvent.updateMany({ _id: { $in: eventIds } }, { $set: { stage: "expired" } });
  }
  console.log(`[Queue] expired ${stale.length} job(s) past 7-day window`);
}

// ---------- Atomic FIFO claim ----------
function claimJob(botIgId) {
  const now = new Date();
  return OutboundJob.findOneAndUpdate(
    { botIgId, status: "queued", runAt: { $lte: now } },
    {
      $set: {
        status: "leased", workerId, leasedAt: now,
        leaseUntil: new Date(now.getTime() + cfg.leaseMs),
      },
      $inc: { attempts: 1 },
    },
    { sort: { createdAt: 1 }, new: true }
  ).lean();
}

async function requeue(job, runAt) {
  await OutboundJob.updateOne(
    { _id: job._id, status: "leased" },
    { $set: { status: "queued", runAt, workerId: null, leaseUntil: null }, $inc: { attempts: -1 } }
  );
}

async function getAccount(botIgId) {
  const hit = credCache.get(botIgId);
  if (hit && Date.now() - hit.at < 60000) return hit;
  const acc = await Account.findOne({ botIgId }).select("+accessToken settings.isActive").lean();
  if (!acc) return null;
  const entry = {
    at: Date.now(),
    isActive: acc.settings?.isActive !== false,
    cred: { botIgId, accessToken: decrypt(acc.accessToken) },
  };
  credCache.set(botIgId, entry);
  return entry;
}

function dispatch(kind, cred, p) {
  if (kind === "private_reply") {
    return sendPrivateReply(cred, p.commentId, p.text, p.buttons || []);
  }
  throw new Error(`Unknown job kind: ${kind}`);
}

async function applyEffects(effects = {}) {
  const { eventId, ruleId, eventSet, eventNow, eventInc, ruleSet, ruleInc } = effects;
  if (eventId) {
    const $set = { ...(eventSet || {}) };
    for (const f of eventNow || []) $set[f] = new Date();
    const upd = {};
    if (Object.keys($set).length) upd.$set = $set;
    if (eventInc && Object.keys(eventInc).length) upd.$inc = eventInc;
    if (Object.keys(upd).length) await CommentEvent.updateOne({ _id: eventId }, upd);
  }
  if (ruleId) {
    const upd = {};
    if (ruleSet && Object.keys(ruleSet).length) upd.$set = ruleSet;
    if (ruleInc && Object.keys(ruleInc).length) upd.$inc = ruleInc;
    if (Object.keys(upd).length) await CommentRule.updateOne({ _id: ruleId }, upd);
  }
}

function classify(error) {
  const s = Number(error?.status) || 0;
  if (s === 429) return { retry: true, delayMs: 15 * 60 * 1000 };
  if (s === 401 || s === 403) return { retry: false };
  if (s === 400 || s === 404 || s === 410) return { retry: false };
  if (s >= 500) return { retry: true, delayMs: null };
  return { retry: true, delayMs: null };
}

// ---------- One job: DM first, public reply isolated ----------
async function processJob(job, publicBudget) {
  if (job.commentAt && Date.now() - new Date(job.commentAt).getTime() > cfg.expiryMs) {
    await OutboundJob.updateOne({ _id: job._id }, {
      $set: { status: "expired", completedAt: new Date(), lastError: "Comment older than 7 days", workerId: null, leaseUntil: null },
    });
    await applyEffects({ eventId: job.effects?.eventId, eventSet: { stage: "expired" } });
    return;
  }

  const acc = await getAccount(job.botIgId);
  if (!acc) {
    await OutboundJob.updateOne({ _id: job._id }, {
      $set: { status: "dead", lastError: "Account not found", completedAt: new Date(), workerId: null, leaseUntil: null },
    });
    return;
  }
  if (!acc.isActive) return requeue(job, new Date(Date.now() + cfg.intervalMs));

  // ---- DM send ----
  try {
    await dispatch(job.kind, acc.cred, job.payload || {});
  } catch (error) {
    const verdict = classify(error);
    const message = String(error?.message || "send failed").slice(0, 400);

    if (!verdict.retry || job.attempts >= job.maxAttempts) {
      await OutboundJob.updateOne({ _id: job._id }, {
        $set: { status: "dead", lastError: message, completedAt: new Date(), workerId: null, leaseUntil: null },
      });
      await applyEffects({ eventId: job.effects?.eventId, eventSet: { stage: "failed" } });
      console.error(`[Queue] ✗ dead ${job.kind}: ${message}`);
      return;
    }

    const delay = verdict.delayMs ?? Math.min(30 * 60 * 1000, 60000 * 2 ** job.attempts);
    await OutboundJob.updateOne({ _id: job._id }, {
      $set: { status: "queued", runAt: new Date(Date.now() + delay), lastError: message, workerId: null, leaseUntil: null },
    });
    console.warn(`[Queue] retry ${job.kind} in ${Math.round(delay / 60000)}min: ${message}`);
    return;
  }

  // ---- DM succeeded ----
  await OutboundJob.updateOne({ _id: job._id }, {
    $set: { status: "sent", sentAt: new Date(), completedAt: new Date(), lastError: "", workerId: null, leaseUntil: null },
  });
  await applyEffects(job.effects);
  console.log(`[Queue] ✓ DM ${job.kind} · ${job.botIgId}`);

  // ---- Public reply: only after DM, isolated try-catch, own hourly cap ----
  const publicText = job.payload?.publicText;
  if (!publicText) return;

  if (publicBudget.left <= 0) {
    console.log(`[Queue] public reply skipped — ${cfg.publicHourlyCap}/hour cap reached`);
    return;
  }

  try {
    await sendCommentReply(acc.cred, job.payload.commentId, publicText);
    publicBudget.left -= 1;
    await OutboundJob.updateOne({ _id: job._id }, { $set: { publicSentAt: new Date() } });
    await applyEffects({
      eventId: job.effects?.eventId,
      eventSet: { publicReplyText: publicText },
      eventNow: ["publicReplyAt"],
    });
    console.log(`[Queue] ✓ public reply → "${publicText}"`);
  } catch (error) {
    // DM already delivered — public failure must never trigger a DM retry
    console.warn(`[Queue] public reply failed (DM unaffected): ${error.message}`);
  }
}

async function processAccount(botIgId) {
  const cutoff = new Date(Date.now() - cfg.windowMs);

  const privateSent = await OutboundJob.countDocuments({
    botIgId, status: "sent", sentAt: { $gte: cutoff },
  });

  if (privateSent >= cfg.privateHourlyCap) {
    console.log(`[Queue] ${botIgId} private-reply cap reached (${privateSent}/${cfg.privateHourlyCap}) — cycle skipped`);
    return;
  }

  const publicSent = await OutboundJob.countDocuments({
    botIgId, publicSentAt: { $gte: cutoff },
  });

  const batch = Math.min(cfg.batchSize, cfg.privateHourlyCap - privateSent);
  const publicBudget = { left: Math.max(0, cfg.publicHourlyCap - publicSent) };

  for (let i = 0; i < batch; i++) {
    if (!running) break;
    const job = await claimJob(botIgId);
    if (!job) break;
    await processJob(job, publicBudget);
    if (i < batch - 1) await sleep(cfg.sendGapMs);
  }
}
async function cycle() {
  if (!running || ticking) return;
  ticking = true;
  lastCycleAt = new Date();
  try {
    await reap();
    await expireOld();

    const accounts = await OutboundJob.distinct("botIgId", {
      status: "queued", runAt: { $lte: new Date() },
    });

    await Promise.all(
      accounts.map((id) =>
        processAccount(id).catch((e) => console.error(`[Queue] ${id} cycle error:`, e.message))
      )
    );
  } catch (error) {
    console.error("[Queue] cycle error:", error.message);
  } finally {
    ticking = false;
  }
}

export function startQueueWorker() {
  if (!cfg.enabled) { console.log("[Queue] disabled via QUEUE_ENABLED"); return; }
  if (running) return;
  running = true;
  cycleTimer = setInterval(cycle, cfg.intervalMs);
  setTimeout(cycle, 5000).unref();
   console.log(
    `[Queue] worker ${workerId} · every ${cfg.intervalMs / 1000}s · ${cfg.batchSize} private replies/cycle · cap ${cfg.privateHourlyCap}/h · public ${cfg.publicHourlyCap}/h · reward & gate send instantly`
  );
}

export async function stopQueueWorker() {
  running = false;
  if (cycleTimer) clearInterval(cycleTimer);
  const deadline = Date.now() + 10000;
  while (ticking && Date.now() < deadline) await sleep(200);
  await OutboundJob.updateMany({ workerId, status: "leased" }, {
    $set: { status: "queued", runAt: new Date(), workerId: null, leaseUntil: null },
    $inc: { attempts: -1 },
  });
  console.log("[Queue] worker stopped, leases released");
}

// ---------- Stats ----------
export async function getQueueStats(botIgId) {
  const cutoff = new Date(Date.now() - cfg.windowMs);

  const [groups, oldest, privateSent, publicSent, recentErrors] = await Promise.all([
    OutboundJob.aggregate([
      { $match: { botIgId } },
      { $group: { _id: "$status", n: { $sum: 1 } } },
    ]),
    OutboundJob.findOne({ botIgId, status: "queued" }).sort({ createdAt: 1 }).select("createdAt").lean(),
    OutboundJob.countDocuments({ botIgId, status: "sent", sentAt: { $gte: cutoff } }),
    OutboundJob.countDocuments({ botIgId, publicSentAt: { $gte: cutoff } }),
    OutboundJob.find({ botIgId, status: "dead" }).sort({ updatedAt: -1 }).limit(5)
      .select("kind lastError updatedAt").lean(),
  ]);

  const byStatus = { queued: 0, leased: 0, sent: 0, expired: 0, dead: 0 };
  for (const g of groups) byStatus[g._id] = g.n;

  const oldestWaitMs = oldest?.createdAt ? Date.now() - new Date(oldest.createdAt).getTime() : 0;
  const etaMinutes = byStatus.queued > 0 ? Math.ceil(byStatus.queued / cfg.batchSize) : 0;

  return {
    byStatus,
    backlog: byStatus.queued,
    inFlight: byStatus.leased,
    oldestWaitMs,
    etaMinutes,
    workerRunning: running,
    lastCycleAt,
    cycleSeconds: cfg.intervalMs / 1000,
    batchSize: cfg.batchSize,
    hourly: {
      private: { sent: privateSent, cap: cfg.privateHourlyCap, remaining: Math.max(0, cfg.privateHourlyCap - privateSent) },
      public: { sent: publicSent, cap: cfg.publicHourlyCap, remaining: Math.max(0, cfg.publicHourlyCap - publicSent) },
    },
    instantLane: ["reward", "follow_gate"],
    expiryDays: 7,
    recentErrors,
  };
}


async function dummy() {
  const data = await OutboundJob.find()
}