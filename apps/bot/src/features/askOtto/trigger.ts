/**
 * Which "@Otto …" messages start Ask Otto. Kept to one small function so the
 * routing can be tuned later without touching the rest.
 *
 * It's a clear trigger on purpose. The message has to start with "set up" (or
 * "setup"), or with "make", "create" or "add" followed by something Otto can
 * set up: a tracker, a live alert or a scheduled summary. "Please", "can you"
 * or "help me" can come first. Everything else sent to @Otto goes on to the
 * other commands, saved replies and AI answers as before, so "@Otto add me to
 * the list" or "@Otto add this as a bug" never start one.
 */

const LEAD_IN = String.raw`(?:(?:please|pls|hey|ok|okay)[,!]?\s+)?(?:(?:can|could|would|will)\s+you\s+(?:please\s+)?|help\s+me\s+)?`;

/** "a", "a new", "me a": words before the thing itself. */
const ARTICLES = String.raw`(?:(?:a|an|the|new|another|one|some|me|us)\s+){0,3}`;
/**
 * Up to two words describing it, like "🔥 reaction" or "weekly". Words that
 * point somewhere else ("add this to the summary", "add me to the tracker")
 * aren't descriptions.
 */
const DESCRIBED = String.raw`(?:(?!(?:to|for|from|in|into|on|of|with|about|at|this|that|these|those|it|me|us|him|them|my|our|your|his|her|their)\b)\S+\s+){0,2}`;
/** Not a feature request: "add a tracker feature", "add tracker support". */
const NOT_A_FEATURE = String.raw`(?!\s+(?:feature|option|setting|command|button|page|type|support|idea)s?\b)`;
const TRACKER = String.raw`(?:tracker|counter)s?\b`;
const ALERT = String.raw`(?:live|stream(?:ing)?|go[\s-]?live|twitch|youtube)[\s-]?alerts?\b`;
/**
 * "@Otto make a summary" summarizes the channel right now, so only a summary
 * on a schedule starts Ask Otto: "a daily summary", "a summary every Monday".
 */
const WHEN = String.raw`(?:day|week|morning|evening|night|weekday|weekend|monday|tuesday|wednesday|thursday|friday|saturday|sunday)s?`;
const SCHEDULED = String.raw`(?=[\s\S]*\b(?:daily|weekly|nightly|scheduled|recurring|regular|auto(?:matic)?|(?:every|each)\s+${WHEN})\b)`;
const SUMMARY = String.raw`summar(?:y|ies)\b`;
const SOMETHING_OTTO_SETS_UP =
  `(?:${ARTICLES}${DESCRIBED}(?:${TRACKER}|${ALERT})|${SCHEDULED}${ARTICLES}${DESCRIBED}${SUMMARY})${NOT_A_FEATURE}`;

/**
 * Matches on the text with Otto's mention taken out. `details` is what follows
 * "set up", or what follows "make", "create" or "add" (which keeps the thing,
 * like "a tracker for 🔥").
 */
export const SETUP_PATTERN = new RegExp(
  `^${LEAD_IN}(?:(?<setUp>set[\\s-]?up)\\b[\\s:,.!-]*|(?:make|create|add)\\s+(?=${SOMETHING_OTTO_SETS_UP}))(?<details>[\\s\\S]*)$`,
  "i",
);

export type SetupRequest = {
  /** What goes to Otto: the whole message, so "set up a tracker for 🔥 reactions" keeps its meaning. */
  request: string;
  /** What they want set up. Empty when they only said "@Otto set up". */
  details: string;
  /**
   * They said "set up". False for "make", "create" and "add", which can also be
   * a feature request ("can you add a birthday tracker?"), so people who can't
   * set things up get Otto's usual answer instead.
   */
  setUp: boolean;
};

/** Is this "@Otto set up …" or "@Otto make a tracker …"? Null for anything else. */
export function setupRequest(text: string): SetupRequest | null {
  const clean = text.replace(/\s+/g, " ").trim();
  const match = SETUP_PATTERN.exec(clean);
  if (!match) return null;
  const details = (match.groups?.details ?? "").replace(/[?.!]+$/, "").trim();
  return { request: clean, details, setUp: !!match.groups?.setUp };
}

/** The thread's name when it isn't clear yet what's being set up. */
export const PLAIN_THREAD_NAME = "Set up with Otto";

/** The thread's name, from what they asked for. Discord allows 100 characters. */
export function threadName(request: string) {
  const text = request.toLowerCase();
  if (/\b(?:live|stream(?:s|er|ing)?|twitch|youtube|go(?:es)? live|alerts?)\b/.test(text)) {
    return "Set up a live alert with Otto";
  }
  if (/\bsummar(?:y|ies|ize|ise)\b/.test(text)) return "Set up a summary with Otto";
  if (/\b(?:track(?:er|ers|ing)?|count(?:s|ing)?|leaderboards?|reactions?)\b/.test(text)) {
    return "Set up a tracker with Otto";
  }
  return PLAIN_THREAD_NAME;
}
