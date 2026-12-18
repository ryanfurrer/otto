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

/**
 * Votes and voters are kept this long after a reply is posted. After that only
 * the counts stay. The one place to change it: the cron, the tests and the
 * dashboard's settings copy all read it.
 */
export const VOTER_DAYS = 7;

/**
 * JSON with every object's keys sorted, so the same settings always give the
 * same text, whatever order they were written in. Arrays keep their order.
 */
export function canonicalJson(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map((item) => canonicalJson(item ?? null)).join(",")}]`;
  if (value !== null && typeof value === "object") {
    const entries = Object.entries(value)
      .filter(([, item]) => item !== undefined)
      .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0));
    return `{${entries.map(([key, item]) => `${JSON.stringify(key)}:${canonicalJson(item)}`).join(",")}}`;
  }
  return JSON.stringify(value) ?? "null";
}

/**
 * A prompt's version: a short hash of everything that shapes the AI's reply
 * (model, limits, effort, system prompt, the user message's template), so any
 * change gets a new version on the Ratings page without anyone keeping a
 * number up to date.
 */
export function promptVersion(setup: Record<string, unknown>) {
  return hashText(canonicalJson(setup));
}

/** A short hash of some text: cyrb53, as 8 hex characters. */
export function hashText(text: string) {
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

/**
 * The areas the staff Ratings page reads apart: one table and one trend line
 * each. Every rated feature belongs to one, and the order is fixed, so an
 * area keeps its color on the chart whatever else has votes.
 */
export const RATING_AREAS = [
  { key: "summaries", label: "Summaries" },
  { key: "ai answers", label: "AI answers" },
] as const;
export type RatingArea = (typeof RATING_AREAS)[number]["key"];

/** Which area each rated feature counts toward. */
export const FEATURE_AREAS: Record<RatedFeature, RatingArea> = {
  summary: "summaries",
  "scheduled summary": "summaries",
  "ai answer": "ai answers",
};
