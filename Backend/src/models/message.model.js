import mongoose from "mongoose";
import { messageButtonSchema } from "./button.schema.js";
const messageSchema = new mongoose.Schema(
  {
    botIgId: {
      type: String,
      required: true,
    },
    conversationId: {
      type: String,
      required: true,
    },
    messageId: {
      type: String,
      unique: true,
      sparse: true,
    },
    senderId: {
      type: String,
      required: true,
    },
    recipientId: {
      type: String,
      required: true,
    },
    text: String,
    direction: {
      type: String,
      enum: ["incoming", "outgoing"],
      required: true,
    },
    messageType: {
      type: String,
      default: "text",
    },
    status: {
      type: String,
     enum: [
  "received",
  "pending",
  "sent",
  "partial",
  "failed",
  "unknown"
],
      default: "received",
    },
    timestamp: {
      type: Date,
      default: Date.now,
    },
      replySource: {
    type: String,
    enum: ["rule", "ai", "fallback", "system", "manual"],
  },
    aiMeta: {
      provider: String, // e.g., 'groq', 'openrouter' (UI mein icon dikhane ke liye)
      model: String,    // jo model finally success hua
      promptTokens: Number,
      completionTokens: Number,
      totalTokens: Number,
      
      // 🆕 Naye Fields for AI Trace
      isFallback: { type: Boolean, default: false }, // Agar sab models fail ho gaye
      totalLatencyMs: Number, // Total time laga reply generate karne mein
      
      attempts: [{ // 🆕 Har model ka attempt record
        model: String,
        status: { type: String, enum: ["success", "failed", "empty"] },
        reason: String, // e.g., "HTTP 429", "Empty response"
        latencyMs: Number,
        code: Number,   // HTTP status code (429, 500, etc.)
      }],
    },
      buttons: { type: [messageButtonSchema], default: [] },
  },
  {
    timestamps: true,
  }
);


messageSchema.index({ conversationId: 1, timestamp: -1 });


messageSchema.index({ botIgId: 1, timestamp: -1 });

export const Message = mongoose.model("Message", messageSchema);