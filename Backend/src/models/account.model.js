import mongoose from "mongoose";
import { messageButtonSchema } from "./button.schema.js";
const keywordRuleSchema = new mongoose.Schema({
  keywords: {
    type: [String], // e.g., ["price", "cost", "fees"]
    required: true,
  },
  matchType: {
    type: String,
    enum: ["exact", "contains"],
    default: "contains",
  },
  reply: {
    type: String,
    required: true,
  },
  isActive: {
    type: Boolean,
    default: true,
  },
    buttons: { type: [messageButtonSchema], default: [] },
});

const aiProviderSchema = new mongoose.Schema({
  provider: {
    type: String, // e.g., "groq", "gemini", "openai", "openrouter", "custom"
    required: true,
    lowercase: true,
    trim: true,
  },
  baseURL: {
    type: String, // Built-in providers ke liye optional, "custom" ke liye required
    trim: true,
  },
  apiKey: {
    type: String,
    required: true,
    select: false,
  },
  models: {
    type: [String], // e.g., ["gpt-4o-mini"] ya ["llama-3.3-70b-versatile"]
    default: [],
  },
  isActive: {
    type: Boolean,
    default: true,
  },
});

const iceBreakerSchema = new mongoose.Schema({
  question: {
    type: String,
    required: true,
    trim: true,
    maxlength: 80, // Meta API hard limit
  },
  payload: {
    type: String,
    required: true,
    trim: true, // e.g., "IB_PRICING_01"
  },
  autoReply: {
    type: String,
    required: true,
    trim: true,
  },
  buttons: {
    type: [messageButtonSchema], // Aapka existing schema
    default: [],
  },
  isActive: {
    type: Boolean,
    default: true,
  },
  synced: {
    type: Boolean,
    default: false,
  },
});

const accountSchema = new mongoose.Schema(
  {
    botIgId: {
      type: String,
      required: true,
      unique: true,
    },
    username: {
      type: String,
      trim: true,
    },

   avatarUrl : {
    type : String,
    default : ""
   },
    accessToken: {
      type: String,
      required: true,
      select: false,
    },
    tokenExpiresAt: Date,

   
    aiProviders: {
      type: [aiProviderSchema],
      default: [],
    },

iceBreakers : {
  type : [iceBreakerSchema],
  default : []
},   
    businessInfo: {
  name: {
    type: String,
    required: true,
    trim: true,
  },
  tone: {
    type: String,
    enum: ["casual", "friendly", "professional"],
    default: "friendly",
  },
  description: {
    type: String,
    default: "",
  },
  contactInfo: {
    phone: { type: String, default: "", trim: true },
    website: { type: String, default: "", trim: true },
    location: { type: String, default: "", trim: true },
  },
  faqs: [
    {
      question: { type: String, trim: true },
      answer: { type: String, trim: true },
    },
  ],
  customInstructions: {
    type: String,
    default: "",
  },
  customSystemPrompt: {
    type: String,
    default: "",
  },
},

    
    keywordRules: {
      type: [keywordRuleSchema],
      default: [],
    },

    
    settings: {
      isDmEnable: {
        type: Boolean,
        default: false,
      },
      autoPauseOnOwnerReply: {type : Boolean, default : true},
      autoPauseHours: {type : Number, default : 1, min : 1, max : 24},
      botMode: {
        type: String,
        enum: ["ai", "rules", "hybrid"],
        default: "hybrid",
      },
      requireFollow: {
        type: Boolean,
        default: false,
      },
      followMessage: {
        type: String,
        default: "Please follow first then we talk! 😊",
      },
      // Sirf "rules" mode mein jab koi keyword match na ho (khali chhodo agar chup rehna ho)
      noMatchReply: {
        type: String,
        default: "",
      },
      fallbackMessage: {
        type: String,
        default: "",
      },
       storyMentionReply: {
        type: String,
        default: "", 
      },
      mediaReply: {
        type: String,
        default: "", 
      },
      replyDelaySeconds : {
     type : Number,
     default : 3,
     min : 1,
     max : 15
   },
   naturalBubbles: {
  type: Boolean,
  default: false,
},
      followButtons: { type: [messageButtonSchema], default: [] },
      
   followReminderCooldownHours: {
     type: Number,
     default: 24,
     min: 6,
     max: 24,
   },
   markAsSeen: { type: Boolean, default: false },
   naturalDelay : {type : Boolean, default : false}
    },
  },
  {
    timestamps: true,
  }
);

export const Account = mongoose.model("Account", accountSchema);