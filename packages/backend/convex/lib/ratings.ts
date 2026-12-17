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
export const vRatedFeature = v.union(v.literal("summary"), v.literal("scheduled summary"));
export type RatedFeature = "summary" | "scheduled summary";

/**
 * The version of each feature's prompt. Change it whenever the prompt
 * changes, so the Ratings page can compare the new one with the old.
 */
export const PROMPT_VERSIONS: Record<RatedFeature, string> = {
  summary: "summary-1",
  "scheduled summary": "summary-1",
};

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
