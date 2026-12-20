const botSentMids = new Set();

export function rememberBotMid(mid) {
  if (!mid) return;
  botSentMids.add(mid);
  // 1 minute baad RAM se khud saaf kar dega
  setTimeout(() => botSentMids.delete(mid), 60000);
}

export function isBotMid(mid) {
  if (!mid || !botSentMids.has(mid)) return false;
  botSentMids.delete(mid); // Match milte hi delete kar dein
  return true;
}
