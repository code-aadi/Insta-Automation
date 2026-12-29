
export function sanitizeEmojiSpam(text) {
  if (!text || typeof text !== "string") return text;

  
  text = text.replace(/([\p{Emoji_Presentation}\p{Extended_Pictographic}])\1+/gu, '$1');

  
  const emojiRegex = /[\p{Emoji_Presentation}\p{Extended_Pictographic}]/gu;
  const emojisFound = text.match(emojiRegex);

  if (emojisFound && emojisFound.length > 3) {
    let emojiCount = 0;
    text = text.replace(emojiRegex, (match) => {
      emojiCount++;
      return emojiCount <= 3 ? match : '';
    });
  }

  text = text.replace(/\s{2,}/g, ' ').replace(/\n{3,}/g, '\n\n').trim();

  return text;
}
