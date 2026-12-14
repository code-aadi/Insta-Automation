import { generateConversationId } from "../helper/conversationId.js";
import { Message } from "../models/message.model.js";

export const getConversationHistory = async (senderId, recipientId) => {
  try {
    const conversationId = generateConversationId(senderId, recipientId);
    const cutoff = new Date(Date.now() - 48 * 60 * 60 * 1000); // Last 48 hours

    const messageData = await Message.find({
      conversationId,
      status: { $ne: "failed" },
      timestamp: { $gte: cutoff },
    })
      .select("direction text -_id")
      .sort({ timestamp: -1 })
      .limit(10)
      .lean();

    return messageData.reverse();
  } catch (error) {
    console.error("DB History Fetch Error:", error.message);
    return [];
  }
};


