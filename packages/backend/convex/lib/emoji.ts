import { customEmojiUrl } from "./discord";

export type ParsedEmoji = {
  /** Match key: custom emoji id, or the unicode emoji without variation selectors or skin tones. */
  emoji: string;
  emojiDisplay: string;
  emojiImageUrl?: string;
};

/** The match key for an emoji as Discord reports it on a reaction. */
export function emojiKey(reaction: { id?: string | null; name?: string | null }) {
  if (reaction.id) return reaction.id;
  return normalizeEmoji(reaction.name ?? "");
}

/**
 * Drop the parts that make one emoji look different without being a different
 * emoji: variation selectors and skin tones. So 🙌, 🙌🏻 and 🙌🏿 all match.
 * Custom emoji ids are digits, which this leaves alone.
 */
export function normalizeEmoji(text: string) {
  return text.replace(/[\u{FE0E}\u{FE0F}\u{1F3FB}-\u{1F3FF}]/gu, "");
}

/**
 * Parse what a person typed or picked: a custom emoji (`<:name:id>` or
 * `<a:name:id>`) or a single unicode emoji.
 */
export function parseEmoji(input: string): ParsedEmoji | null {
  const trimmed = input.trim();
  const custom = /^<(a?):(\w{2,32}):(\d{15,25})>$/.exec(trimmed);
  if (custom) {
    const animated = custom[1] === "a";
    return {
      emoji: custom[3],
      emojiDisplay: trimmed,
      emojiImageUrl: customEmojiUrl(custom[3], animated),
    };
  }
  if (trimmed.length === 0 || trimmed.length > 32) return null;
  // Must be emoji only: no letters, digits or spaces.
  if (!/^\p{Extended_Pictographic}/u.test(trimmed) && !/^\p{Regional_Indicator}/u.test(trimmed)) {
    return null;
  }
  if (/[\p{L}\p{N}\s]/u.test(trimmed.replace(/\p{Emoji_Modifier}/gu, ""))) {
    return null;
  }
  return { emoji: normalizeEmoji(trimmed), emojiDisplay: trimmed };
}
