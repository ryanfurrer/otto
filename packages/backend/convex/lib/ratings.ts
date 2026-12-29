/**
 * Ratings on Otto's AI replies: Otto puts a "useful" and a "not useful"
 * button under its reply (older replies got reactions instead), and people's
 * votes are counted per feature and per prompt version, so staff can see what
 * needs work (the staff Ratings page).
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

// ------------------------------------------------------------ buttons

/**
 * The rating buttons' custom ids. They don't name the reply: the buttons sit
 * on it, and Discord sends the message's id with every press, so nothing has
 * to be remembered between restarts.
 */
export const RATING_BUTTON = { up: "rating:up", down: "rating:down" } as const;
const UNDO = "rating:undo:";

/** What a rating button press asks for: a vote, or undoing one back to `to` on the reply `messageId`. */
export type RatingPress = { kind: "vote"; vote: Vote } | { kind: "undo"; messageId: string; to: Vote | null };

/** The Undo button's custom id: put the vote on `messageId` back to `to`. */
export function undoButtonId(messageId: string, to: Vote | null) {
  return `${UNDO}${messageId}:${to ?? "none"}`;
}

/** Which press a button's custom id is, or null if it isn't a rating button. */
export function parseRatingButton(customId: string): RatingPress | null {
  if (customId === RATING_BUTTON.up) return { kind: "vote", vote: "up" };
  if (customId === RATING_BUTTON.down) return { kind: "vote", vote: "down" };
  const undo = /^rating:undo:(\d+):(up|down|none)$/.exec(customId);
  if (!undo) return null;
  return { kind: "undo", messageId: undo[1]!, to: undo[2] === "none" ? null : (undo[2] as Vote) };
}

/** Any of a message's top-level components, as Discord's API gives them: only what's needed to find the rating row. */
type ApiRow = { type: number; components?: readonly object[] };

/**
 * The row of rating buttons, as Discord's API takes it. Before anyone votes
 * they say what they mean ("Useful", "Not useful"); after, they show the counts.
 */
export function ratingButtonRow(counts: { up: number; down: number } = { up: 0, down: 0 }) {
  const voted = counts.up + counts.down > 0;
  const button = (vote: Vote, label: string) => ({
    type: 2 as const,
    style: 2 as const,
    custom_id: RATING_BUTTON[vote],
    emoji: { name: RATING_EMOJI[vote] },
    label: voted ? String(counts[vote]) : label,
  });
  return { type: 1 as const, components: [button("up", "Useful"), button("down", "Not useful")] };
}

const isRatingRow = (row: ApiRow) =>
  !!row.components?.some((c) => "custom_id" in c && typeof c.custom_id === "string" && c.custom_id.startsWith("rating:"));

/** A message's rows with the rating row showing new counts. Messages without one are left as they are. */
export function withRatingCounts<Row extends ApiRow>(rows: Row[], counts: { up: number; down: number }) {
  return rows.map((row) => (isRatingRow(row) ? ratingButtonRow(counts) : row));
}

/** A message's rows without the rating row, or null if it has none. */
export function withoutRatingRow<Row extends ApiRow>(rows: Row[]) {
  return rows.some(isRatingRow) ? rows.filter((row) => !isRatingRow(row)) : null;
}

/** How a press came out, from ratings.press and ratings.setVote. */
export type PressResult =
  | {
      status: "counted";
      vote: Vote | null;
      previous: Vote | null;
      up: number;
      down: number;
      /** A Not-useful vote on an AI answer nothing is kept for yet: the bot sends the text to keptAnswers.keep. */
      keep?: true;
    }
  | { status: "closed" | "off" | "unknown" };

/** What Otto tells the person who pressed, only them. */
export function pressReply(result: PressResult) {
  switch (result.status) {
    case "counted":
      if (!result.vote) return "Took your vote back.";
      return result.keep
        ? "Thanks. The people who make Otto can read this answer and the question it replied to, with the asker's name and any mentions removed."
        : "Thanks, that helps tune Otto.";
    case "closed":
      return `Voting on this reply closed ${VOTER_DAYS} days after it was posted.`;
    case "off":
      return "Rating is turned off in this server.";
    case "unknown":
      return "This reply can't be rated.";
  }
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
