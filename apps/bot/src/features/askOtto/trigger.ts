/**
 * Which "@Otto …" messages start Ask Otto. Kept to one small function so the
 * routing can be tuned later without touching the rest.
 *
 * It's a clear trigger on purpose: the message has to start with "set up"
 * (or "setup"), optionally after "please" or "can you". Everything else sent to
 * @Otto goes on to saved replies and AI answers as before.
 */

/** Matches on the text with Otto's mention taken out. `details` is what follows "set up". */
export const SETUP_PATTERN =
  /^(?:(?:please|pls|hey|ok|okay)[,!]?\s+)?(?:(?:can|could|would|will)\s+you\s+(?:please\s+)?|help\s+me\s+)?set[\s-]?up\b[\s:,.!-]*(?<details>[\s\S]*)$/i;

export type SetupRequest = {
  /** What goes to Otto: the whole message, so "set up a tracker for 🔥 reactions" keeps its meaning. */
  request: string;
  /** Only what came after "set up". Empty when they only said "@Otto set up". */
  details: string;
};

/** Is this "@Otto set up …"? Null for anything else. */
export function setupRequest(text: string): SetupRequest | null {
  const clean = text.replace(/\s+/g, " ").trim();
  const match = SETUP_PATTERN.exec(clean);
  if (!match) return null;
  const details = (match.groups?.details ?? "").replace(/[?.!]+$/, "").trim();
  return { request: clean, details };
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
