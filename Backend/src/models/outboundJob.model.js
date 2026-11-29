import mongoose from "mongoose";

const outboundJobSchema = new mongoose.Schema(
  {
    botIgId: { type: String, required: true, index: true },
       kind: { type: String, enum: ["private_reply"], required: true },
    payload: { type: Object, default: {} },
    effects: { type: Object, default: {} },

    commentAt: { type: Date, default: null },

    status: {
      type: String,
      enum: ["queued", "leased", "sent", "expired", "dead"],
      default: "queued",
      index: true,
    },

    attempts: { type: Number, default: 0 },
    maxAttempts: { type: Number, default: 5 },
    runAt: { type: Date, default: Date.now },

    workerId: { type: String, default: null },
    leasedAt: Date,
    leaseUntil: { type: Date, default: null },

    sentAt: { type: Date, default: null },
    publicSentAt: { type: Date, default: null },

    lastError: { type: String, default: "" },
    dedupeKey: { type: String, default: undefined },
    completedAt: { type: Date, default: null },
  },
  { timestamps: true }
);

outboundJobSchema.index({ status: 1, runAt: 1, createdAt: 1 });
outboundJobSchema.index({ botIgId: 1, status: 1, sentAt: -1 });
outboundJobSchema.index({ botIgId: 1, publicSentAt: -1 });
outboundJobSchema.index({ botIgId: 1, status: 1, createdAt: 1 });
outboundJobSchema.index({ status: 1, commentAt: 1 });
outboundJobSchema.index({ dedupeKey: 1 }, { unique: true, sparse: true });
outboundJobSchema.index({ leaseUntil: 1 });
outboundJobSchema.index({ completedAt: 1 }, { expireAfterSeconds: 14 * 24 * 3600 });

export const OutboundJob = mongoose.model("OutboundJob", outboundJobSchema);