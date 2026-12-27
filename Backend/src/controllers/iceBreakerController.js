import { Account } from "../models/account.model.js";
import { decrypt } from "../helper/crypto.js";
import { syncIceBreakersToMeta, deleteIceBreakersFromMeta } from "../services/instagram.service.js";
// 1. GET: Fetch Ice Breakers
export async function getIceBreakers(req, res) {
  try {
    const  botIgId  = req.botIgId; // Apne auth middleware ke hisaab se adjust karein
    const account = await Account.findOne({ botIgId }).select("iceBreakers").lean();
    
    res.status(200).json({ 
      success: true, 
      data: account?.iceBreakers || [] 
    });
  } catch (error) {
    console.error("Get Ice Breakers Error:", error);
    res.status(500).json({ success: false, message: "Internal server error" });
  }
}

// 2. POST/PUT: Save & Sync Ice Breakers
export async function saveIceBreakers(req, res) {
  try {
    const  botIgId  = req.botIgId;
    const { iceBreakers, syncToMeta } = req.body; 

    if (!Array.isArray(iceBreakers) || iceBreakers.length > 4) {
      return res.status(400).json({ success: false, message: "Maximum 4 Ice Breakers allowed." });
    }

    // DB mein save karne layak clean array banao
    const processed = iceBreakers.map((ib, index) => ({
      question: ib.question?.trim(),
      autoReply: ib.autoReply?.trim(),
      payload: ib.payload || `IB_${Date.now().toString(36).toUpperCase()}_${index}`,
      buttons: ib.buttons || [],
      isActive: ib.isActive !== false,
      synced: false, // save hote hi false, Meta push hone par true hoga
    }));

    // Step A: DB mein save karo (select options ke ANDAR, chaining nahi)
    const updatedAccount = await Account.findOneAndUpdate(
      { botIgId },
      { $set: { iceBreakers: processed } },
      { new: true, runValidators: true, select: "+accessToken" }
    );

    if (!updatedAccount) {
      return res.status(404).json({ success: false, message: "Account not found" });
    }

    // Step B: Sirf tabhi Meta push karo jab syncToMeta === true
    if (syncToMeta === true) {
      try {
        const accessToken = decrypt(updatedAccount.accessToken)?.trim();
        if (processed.length === 0) {
          await deleteIceBreakersFromMeta(accessToken);
        } else {
          await syncIceBreakersToMeta(accessToken, processed);
        }
        await Account.updateOne({ botIgId }, { $set: { "iceBreakers.$[].synced": true } });
        processed.forEach((ib) => (ib.synced = true));
      } catch (metaError) {
        console.error("Meta Sync Error:", metaError.message);
       
      }
    }

    
    const data = updatedAccount.iceBreakers.map((ib) => ({
      id: ib._id,
      question: ib.question,
      payload: ib.payload,
      autoReply: ib.autoReply,
      buttons: ib.buttons,
      isActive: ib.isActive,
      synced: ib.synced,
    }));

    res.status(200).json({ success: true, data });
  } catch (error) {
    console.error("Save Ice Breakers Error:", error);
    res.status(500).json({ success: false, message: "Internal server error" });
  }
}

// 3. DELETE: Clear all Ice Breakers
export async function deleteIceBreakers(req, res) {
  try {
    const  botIgId  = req.botIgId;

    // Step A: DB se clear karo
    await Account.updateOne({ botIgId }, { $set: { iceBreakers: [] } });

    // Step B: Meta API se delete karo
    const account = await Account.findOne({ botIgId }).select("+accessToken").lean();
    if (account?.accessToken) {
      const accessToken = decrypt(account.accessToken);
      await deleteIceBreakersFromMeta(accessToken);
    }

    res.status(200).json({ success: true, message: "Ice Breakers deleted successfully." });
  } catch (error) {
    console.error("Delete Ice Breakers Error:", error);
    res.status(500).json({ success: false, message: "Internal server error" });
  }
}

export async function pushIceBreakersToMeta(req, res) {
  try {
    const  botIgId  = req.botIgId;
    const account = await Account.findOne({ botIgId }).select("+accessToken iceBreakers").lean();

    if (!account) {
      return res.status(404).json({ success: false, message: "Account not found" });
    }

    const accessToken = decrypt(account.accessToken)?.trim();
    const active = (account.iceBreakers || []).filter((ib) => ib.isActive !== false);

    if (active.length === 0) {
     const deletebr = await deleteIceBreakersFromMeta(accessToken);
     console.log(deletebr)
    } else {
     await syncIceBreakersToMeta(accessToken, active);
    }

    // Sab ko synced=true mark karo
    await Account.updateOne({ botIgId }, { $set: { "iceBreakers.$[].synced": true } });

    const data = active.map((ib) => ({
      id: ib._id,
      question: ib.question,
      payload: ib.payload,
      autoReply: ib.autoReply,
      buttons: ib.buttons,
      isActive: ib.isActive,
      synced: true,
    }));

    res.json({ success: true, message: "Ice Breakers pushed to Instagram!", data });
  } catch (error) {
    console.error("Push Ice Breakers Error:", error);
    res.status(500).json({ success: false, message: error.message });
  }
}