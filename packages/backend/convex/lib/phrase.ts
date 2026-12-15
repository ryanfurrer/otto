/**
 * Phrase matching, shared by the bot (live messages) and backfills (history),
 * so both count exactly the same things.
 *
 * A phrase matches as whole words: "ayo wtf" matches "AYO WTF lol" but not
 * "kayo wtfff". Any run of spaces in the phrase matches any run of whitespace.
 * Case is ignored unless `matchCase` is set.
 */
export function phraseRegex(phrase: string, matchCase = false): RegExp {
  const pattern = phrase
    .trim()
    .split(/\s+/)
    .map((word) => word.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"))
    .join("\\s+");
  return new RegExp(`(?<![\\p{L}\\p{N}_])${pattern}(?![\\p{L}\\p{N}_])`, matchCase ? "u" : "iu");
}

export function matchesPhrase(text: string, phrase: string, matchCase = false): boolean {
  return phraseRegex(phrase, matchCase).test(text);
}

export const PHRASE_MIN = 2;
export const PHRASE_MAX = 100;
