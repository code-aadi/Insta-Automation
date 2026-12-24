const botSentMids = new Set();

export function rememberBotMid(mid) {
  if (!mid) return;
  if (botSentMids.has(mid)) return; // Agar pehle se hai toh ignore karo

  botSentMids.add(mid);
  
  // 1 minute (60,000 ms) baad RAM se khud saaf kar dega
  setTimeout(() => {
    botSentMids.delete(mid);
  }, 60000);
}

export function isBotMid(mid) {
  if (!mid) return false;
  
  // ⚠️ Yahan se .delete(mid) HATA DIYA GAYA HAI
  // Sirf check karein, cleanup ka kaam upar wale setTimeout ko karne dein.
  return botSentMids.has(mid);
}
