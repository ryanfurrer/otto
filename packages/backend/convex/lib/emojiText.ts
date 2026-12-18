/**
 * Finding emoji in message text, for emoji use trackers. Shared by the bot
 * (live messages) and backfills (history), so both count exactly the same
 * things. No imports: safe to use from the bot and the web.
 */

/**
 * Drop the parts that make one emoji look different without being a different
 * emoji: variation selectors and skin tones. So 🙌, 🙌🏻 and 🙌🏿 all match.
 * Custom emoji ids are digits, which this leaves alone.
 */
export function normalizeEmoji(text: string) {
  return text.replace(/[\u{FE0E}\u{FE0F}\u{1F3FB}-\u{1F3FF}]/gu, "");
}

/** A server emoji as it appears in message text: `<:name:id>` or `<a:name:id>`. */
const CUSTOM = /<a?:\w{2,32}:(\d{15,25})>/g;

/**
 * One unicode emoji: a flag (two regional indicators), or a pictograph with an
 * optional variation selector or skin tone, joined to more by zero-width
 * joiners (👨‍👩‍👧).
 */
const UNICODE =
  /\p{Regional_Indicator}{2}|\p{Extended_Pictographic}[\u{FE0F}\p{Emoji_Modifier}]?(?:\u{200D}\p{Extended_Pictographic}[\u{FE0F}\p{Emoji_Modifier}]?)*/gu;

/**
 * Every emoji a message's text uses, as match keys (custom emoji id, or the
 * unicode emoji without variation selectors or skin tones), each once.
 */
export function emojisInText(text: string): string[] {
  const found = new Set<string>();
  for (const match of text.matchAll(CUSTOM)) found.add(match[1]);
  // Custom emoji names are plain text, so take them out before looking for unicode.
  for (const match of text.replace(CUSTOM, " ").matchAll(UNICODE)) found.add(normalizeEmoji(match[0]));
  return [...found];
}

/** Which of `keys` (a tracker's emoji) the text uses. */
export function trackerEmojisIn(text: string, keys: string[]): string[] {
  if (keys.length === 0) return [];
  const used = new Set(emojisInText(text));
  return keys.filter((key) => used.has(key));
}
