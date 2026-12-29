/**
 * Telling feedback apart from everything else people say to Otto. Plain text
 * in, plain answers out: no Discord, no network, so it's easy to test.
 */

/** idea: something new. improvement: something that exists, made better. */
export type Kind = "idea" | "improvement" | "bug" | "other";

export const KIND_NAME: Record<Kind, string> = {
  idea: "idea",
  improvement: "improvement",
  bug: "bug report",
  other: "feedback",
};

/** The one-line difference between the two kinds people mix up. Shown wherever both are offered. */
export const IDEA_VS_IMPROVEMENT = "Idea: something new. Improvement: a change to something Otto already does.";

/** A pattern where a straight apostrophe also matches a curly one, so "it’d" reads like "it'd". */
function pattern(source: string) {
  return new RegExp(source.replace(/'/g, "['’]"), "i");
}

// Ideas go by many names: "feature", "feat", "feature-request", "request", "suggestion".
// Improvements too: "improvement", "improve", "enhancement".
const KIND_WORDS =
  String.raw`bug(?:[\s-]+report)?|feat(?:ure)?(?:[\s-]+request)?|request|idea|suggestion|` +
  String.raw`improve(?:ment)?|enhancement(?:[\s-]+request)?|feedback`;

/**
 * "@Otto bug: …", "@Otto idea: …", "@Otto improvement: …", "@Otto I found a bug when …", or a
 * reply saying "@Otto this is a bug" or "@Otto file that as a feature". It has to start the
 * message, so talking about bugs files nothing.
 */
export const FEEDBACK_PATTERN = pattern(
  "^" +
    // "file that as a …", "send this as …": an instruction about the message they replied to.
    String.raw`(?<ask>(?:please\s+)?(?:file|log|send|report|submit|add|save)\s+(?:this|that|it)\s+(?:as|to)\s+)?` +
    // "I found a …", "this is a …": a sentence worth keeping whole.
    String.raw`(?<leadIn>(?:i\s+(?:have|found|got|think\s+i\s+found)|i've\s+(?:got|found)|here'?s|there'?s|this\s+is|that'?s|it'?s)\s+)?` +
    String.raw`(?:an?\s+|another\s+|some\s+|my\s+)?(?:new\s+|quick\s+|small\s+)?(?<word>${KIND_WORDS})\b\s*(?<separator>[:.,!\-–—]?)\s*(?<rest>[\s\S]*)$`,
);

/** The kind a word in FEEDBACK_PATTERN files as. */
export function kindOf(word: string): Kind {
  const w = word.toLowerCase();
  if (w.startsWith("bug")) return "bug";
  if (w.startsWith("improve") || w.startsWith("enhancement")) return "improvement";
  if (w === "feedback") return "other";
  return "idea";
}

// ------------------------------------------------------------ Suggestions in plain words

/** "hey otto, …", "also, i think …": words before the suggestion itself. */
const OPENER =
  String.raw`^(?:(?:hey|hi|yo|also|so|btw|ok(?:ay)?|honestly|otto)[,!.]?\s+)*` +
  String.raw`(?:i\s+(?:think|feel\s+like)\s+|imo,?\s+|maybe\s+|ngl,?\s+)?`;

/** Things you can add or make: who has to do the work. */
const MAKER = String.raw`(?:we|you(?:\s+guys)?|y'?all|otto|the\s+bot)`;
const ADD_VERB = String.raw`(?:add|have|get|make|let|allow|support|show|include|offer|track|be\s+able)`;
const NICE = String.raw`(?:nice|great|cool|awesome|helpful|useful|neat|good|amazing|handy|sick|dope)`;

/**
 * Clearly a suggestion for Otto: "we should add …", "it would be nice if …", "I wish Otto could …".
 * Otto asks before sending (see offerFeedback), so a wrong guess costs one click.
 */
export const SUGGESTION_PATTERN = pattern(
  OPENER +
    "(?:" +
    [
      String.raw`${MAKER}\s+(?:really\s+)?(?:should|need\s+to|ought\s+to)\s+(?:really\s+|also\s+|maybe\s+|probably\s+|definitely\s+)?${ADD_VERB}\b`,
      String.raw`(?:it|that)(?:\s+would|'d)\s+be\s+(?:really\s+|so\s+|super\s+|very\s+)?${NICE}\s+(?:if|to)\b`,
      String.raw`would(?:n't|\s+not)?\s+(?:it\s+)?be\s+(?:really\s+|so\s+|super\s+)?${NICE}\s+(?:if|to)\b`,
      String.raw`i\s+wish\s+(?:otto|you|the\s+bot|we|there\s+(?:was|were))\b`,
      String.raw`(?:i'd|i\s+would)\s+(?:really\s+)?(?:like|love)\s+(?:it\s+if|to\s+see|to\s+be\s+able|an?\s+(?:way|option|setting))\b`,
      String.raw`what\s+if\s+(?:otto|you|we|the\s+bot)\s+could\b`,
      String.raw`how\s+about\s+(?:adding|an?\s+(?:way|option|setting|command))\b`,
      String.raw`(?:there\s+should\s+be|we\s+need)\s+(?:an?\s+|some\s+)?(?:way|option|setting|command|feature|button)\b`,
    ].join("|") +
    ")",
);

/** Who an "add" is for. "Can you add me to the list" asks Otto to do something now, not to build something. */
const NOT_A_BUILD = String.raw`(?!\s+(?:me|us|him|her|them|this|that|it|<@)\b)`;

/**
 * Might be a suggestion, might be a question or a request for right now: "can you add …",
 * "please add …". These go to saved replies and AI answers first, and Otto only offers to send
 * them as feedback when there's no answer.
 */
export const MAYBE_SUGGESTION_PATTERN = pattern(
  OPENER +
    "(?:" +
    [
      String.raw`(?:can|could|would|will)\s+(?:you|otto|the\s+bot)\s+(?:please\s+|maybe\s+|ever\s+)?(?:add|support|get|have)\b${NOT_A_BUILD}`,
      String.raw`please\s+(?:add|support|make|let|allow)\b${NOT_A_BUILD}`,
      String.raw`(?:is\s+it\s+possible|any\s+chance)\s+(?:that\s+)?(?:you|otto|the\s+bot)\s+(?:could|can|will|would|might)\s+(?:add|support)\b`,
      String.raw`add\s+(?:support\s+for|the\s+ability|a\s+way|an?\s+option|an?\s+setting)\b`,
    ].join("|") +
    ")",
);

/** Words that say something already there should get better. */
const IMPROVE_WORDS =
  /\b(?:better|improve\w*|faster|quicker|easier|simpler|clearer|smoother|cleaner|instead|change|tweak|less)\b/i;

/** Quoted bits, like 'improvement' in "add an 'improvement' type", say what it's about, not which kind it is. */
const QUOTED = /"[^"]*"|“[^”]*”|‘[^’]*’|`[^`]*`|(?<![\w'])'[^']*'(?![\w'])/g;

/** Idea or improvement, by its words. A guess: Otto offers both. */
export function guessKind(text: string): "idea" | "improvement" {
  return IMPROVE_WORDS.test(text.replace(QUOTED, " ")) ? "improvement" : "idea";
}

/**
 * A suggestion for Otto written in plain words, and how sure that is:
 * `sure` asks right away; otherwise answers come first.
 */
export function suggestionOf(text: string): { kind: "idea" | "improvement"; sure: boolean } | null {
  const t = text.trim();
  if (SUGGESTION_PATTERN.test(t)) return { kind: guessKind(t), sure: true };
  if (MAYBE_SUGGESTION_PATTERN.test(t)) return { kind: guessKind(t), sure: false };
  return null;
}
