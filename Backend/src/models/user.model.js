import mongoose from "mongoose";

const userSchema = new mongoose.Schema(
  {
    botIgId: {
      type: String,
      required: true,
    },
    instagramId: {
      type: String,
      required: true,
    },
    username: String,
    name: String,
    profilePic: String,
    followerCount: Number,
    botEnabled: { type: Boolean, default: true },
    isFollowing: {
      type: Boolean,
      default: false,
    },
    pausedUntil : {type : Date, default : null},
    firstMessageAt: Date,
    lastMessageAt: Date,
  lastFollowReminderAt: Date,
  },
  {
    timestamps: true,
  }
);

// Har client (botIgId) ke liye har user (instagramId) alag aur unique hoga
userSchema.index({ botIgId: 1, instagramId: 1 }, { unique: true });

export const User = mongoose.model("User", userSchema);

