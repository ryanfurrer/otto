/**
 * A tracker's lists of emoji or phrases: limits, and turning what someone
 * typed into items. No imports: safe to use from the bot and the web.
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
