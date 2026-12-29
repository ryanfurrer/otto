/**
 * Not-useful AI answers Otto keeps for a while, so its developer can see why
 * an answer missed (the staff Ratings page). Only an AI answer someone marks
 * Not useful, only in a server where rating is on. The question and the
 * answer are kept with names and mentions removed, for KEPT_DAYS or until
 * staff review them, whichever comes first.
 *
 * Plain functions only (no Convex imports), so the tests and the dashboard can
 * use them.
 */
/** How long a kept answer waits for review. The one place to change it: the prune, the tests and the dashboard's copy read it. */
export const KEPT_DAYS = 30;
/** The most of each that's kept. The question is a message; the answer fits a Discord message. */
export const QUESTION_MAX = 500;
export const ANSWER_MAX = 2000;
/** The fewest votes a version needs before the Ratings page says how useful it is. */
export const MIN_VERSION_VOTES = 30;

/** The fewest similar answers that make a theme. */
export const MIN_THEME_ANSWERS = 2;
/** The most waiting answers one weekly review reads, oldest first. */
export const REVIEW_MAX = 60;
/** The most themes one weekly review makes. */
export const MAX_THEMES = 10;

/** What a reviewer decided. The text is deleted either way; only the count is kept. */
export const REVIEW_OUTCOMES = ["fixPrompt", "savedReply", "ignore"] as const;
export type ReviewOutcome = (typeof REVIEW_OUTCOMES)[number];

/** What replaces a mention or a name, so the sentence still reads. */
const SOMEONE = "[someone]";

const escapeRegExp = (text: string) => text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/** Cut text to `max` characters, with an ellipsis if anything went. */
function cap(text: string, max: number) {
  const chars = [...text];
  return chars.length <= max ? text : `${chars.slice(0, max - 1).join("").trimEnd()}…`;
}

/**
 * Text with the people taken out: Discord's mention tokens (`<@123>`,
 * `<@!123>`, `<@&123>`), @everyone and @here, and any of `names` (the asker's
 * username, display name and nickname) wherever they appear as a word. Names
 * of people nobody told us about can't be found, which is why nothing around
 * the question is kept.
 *
 * Mentions at the very start are dropped, since the question always begins
 * with a mention of Otto. `<#123>` channel tokens aren't a person: they become
 * "#channel". Extra spaces are collapsed and the result is cut to `max`.
 */
export function scrubText(text: string, names: string[], max: number) {
  let clean = text
    .replace(/^(?:\s*<@[!&]?\d+>)+/, "")
    .replace(/<@[!&]?\d+>/g, SOMEONE)
    .replace(/<#\d+>/g, "#channel")
    .replace(/<a?:\w+:\d+>/g, "")
    .replace(/@(?:everyone|here)\b/g, SOMEONE);
  const words = [...new Set(names.map((name) => name.trim()).filter((name) => [...name].length >= 2))].sort(
    (a, b) => b.length - a.length,
  );
  for (const name of words) {
    clean = clean.replace(
      new RegExp(`@?(?<![\\p{L}\\p{N}_])${escapeRegExp(name)}(?![\\p{L}\\p{N}_])`, "giu"),
      SOMEONE,
    );
  }
  return cap(clean.replace(/\s+/g, " ").trim(), max);
}
