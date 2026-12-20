/**
 * A tracker's lists of emoji, phrases and test messages: limits, and turning
 * what someone typed into items. No imports: safe to use from the bot and the
 * web.
 */

/** Per tracker: emoji for reaction trackers, phrases for phrase trackers. */
export const MAX_EMOJIS = 10;
export const MAX_PHRASES = 10;
/** Per soundboard tracker, when it counts chosen sounds rather than all of them. */
export const MAX_SOUNDS = 25;
/** A tracker's optional description. */
export const DESCRIPTION_MAX = 200;

/**
 * Split what someone typed into separate emoji: "🙌 👏<:kudos:123>" →
 * ["🙌", "👏", "<:kudos:123>"]. Spaces and commas between them are optional.
 * Anything that isn't an emoji comes back as its own piece, so it fails
 * validation instead of disappearing.
 */
export function splitEmojis(text: string): string[] {
  const pieces: string[] = [];
  for (const part of text.split(/(<a?:\w{2,32}:\d{15,25}>)/)) {
    if (part.startsWith("<")) {
      pieces.push(part);
      continue;
    }
    for (const { segment } of new Intl.Segmenter().segment(part)) {
      if (!/^[\s,]+$/.test(segment)) pieces.push(segment);
    }
  }
  return pieces;
}

/** Split a comma-separated list of phrases, dropping empty ones. */
export function splitPhrases(text: string): string[] {
  return text
    .split(",")
    .map((p) => p.trim())
    .filter((p) => p.length > 0);
}

/** Phrase trackers: saved test messages, each with whether it should count. */
export const MAX_TEST_MESSAGES = 20;
export const TEST_MESSAGE_MAX = 200;

export type TestMessage = { text: string; shouldCount: boolean };

/** A test message as it's kept: one line, trimmed. */
export function cleanTestMessage(text: string): string {
  return text.replace(/\s+/g, " ").trim();
}

/**
 * Add test messages to a list: ones already there (same text) are skipped,
 * and so are empty or too-long ones. The list never passes
 * `MAX_TEST_MESSAGES`: what doesn't fit is left out and counted in `skipped`.
 */
export function addTestMessages(
  list: TestMessage[],
  added: TestMessage[],
): { list: TestMessage[]; added: number; skipped: number } {
  const next = [...list];
  let count = 0;
  let skipped = 0;
  for (const message of added) {
    const text = cleanTestMessage(message.text);
    if (!text || text.length > TEST_MESSAGE_MAX || next.some((m) => m.text === text)) continue;
    if (next.length >= MAX_TEST_MESSAGES) {
      skipped++;
      continue;
    }
    next.push({ text, shouldCount: message.shouldCount });
    count++;
  }
  return { list: next, added: count, skipped };
}
