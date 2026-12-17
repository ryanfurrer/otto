/**
 * Ratings on Otto's AI replies: Otto reacts to its own reply with a "useful"
 * and a "not useful" emoji, and people's votes are counted per feature and
 * per prompt version, so staff can see what needs work (the staff Ratings
 * page).
 *
 * Shared with the bot, so nothing here touches the database or the network.
 */
import { v } from "convex/values";

/**
 * The two emoji Otto adds. Unicode for now; to use Otto's own emoji, upload
 * them as application emoji in the Discord developer portal and put them here
 * as `<:name:id>`.
 */
export const RATING_EMOJI = { up: "👍", down: "👎" } as const;

export type Vote = keyof typeof RATING_EMOJI;
export const vVote = v.union(v.literal("up"), v.literal("down"));

/** The AI replies people can rate. Same names as on the Usage page. */
export const vRatedFeature = v.union(
  v.literal("summary"),
  v.literal("scheduled summary"),
  v.literal("ai answer"),
);
export type RatedFeature = "summary" | "scheduled summary" | "ai answer";

/** Votes and voters are kept this long after a reply is posted. After that only the counts stay. */
export const VOTER_DAYS = 30;

/**
 * A prompt's version: a short hash of its text, so any change to the prompt
 * gets a new version on the Ratings page without anyone keeping a number up
 * to date. cyrb53, as 8 hex characters.
 */
export function promptVersion(text: string) {
  let h1 = 0xdeadbeef;
  let h2 = 0x41c6ce57;
  for (let i = 0; i < text.length; i++) {
    const ch = text.charCodeAt(i);
    h1 = Math.imul(h1 ^ ch, 2654435761);
    h2 = Math.imul(h2 ^ ch, 1597334677);
  }
  h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507) ^ Math.imul(h2 ^ (h2 >>> 13), 3266489909);
  h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507) ^ Math.imul(h1 ^ (h1 >>> 13), 3266489909);
  const hash = 4294967296 * (2097151 & h2) + (h1 >>> 0);
  return hash.toString(16).padStart(14, "0").slice(-8);
}

/** How the bot names an emoji on a reaction: a custom emoji's id, or the unicode emoji without U+FE0F. */
export function emojiKeyOf(emoji: string) {
  return /^<a?:\w+:(\d+)>$/.exec(emoji)?.[1] ?? emoji.replace(/️/g, "");
}

/** Which vote a reaction is, from its emoji key, if it's one of the two. */
export function voteFor(key: string): Vote | null {
  if (key === emojiKeyOf(RATING_EMOJI.up)) return "up";
  if (key === emojiKeyOf(RATING_EMOJI.down)) return "down";
  return null;
}

/** An emoji as Discord's reaction endpoints want it in the URL: `name:id`, or the unicode emoji. */
export function reactionPath(emoji: string) {
  const custom = /^<a?:(\w+):(\d+)>$/.exec(emoji);
  return encodeURIComponent(custom ? `${custom[1]}:${custom[2]}` : emoji);
}
