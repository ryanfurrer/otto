/**
 * Patterns for phrase trackers: a regular expression to look for, beside or
 * instead of a list of phrases, for things like "clanka, clanker and their
 * plurals". Shared by the
 * backend (saving, backfills), the bot (live messages) and the dashboard (the
 * live tester), so all three agree on what counts. No server imports.
 *
 * Like phrases, a pattern counts once per message, however many times it
 * matches. A message that says a phrase and matches the pattern still counts
 * once. Case is ignored unless the tracker's `matchCase` is set.
 *
 * Safety. JavaScript regular expressions can't be stopped once they start, and
 * one slow pattern would freeze the bot for every server. So a pattern is
 * checked before it's saved (`checkPattern`):
 * - Up to `PATTERN_MAX` characters, and it has to compile.
 * - No backreferences (`\1`, `\k<name>`).
 * - A group that repeats (`+`, `*`, `{2,}`) can't have repeats or choices
 *   (`|`) inside it. `(a+)+` and `(a|aa)+` take exponential time.
 * - At most one "open-ended" repeat. Two repeats that can match the same
 *   characters near each other (`.*.*`, `\w+\w+`, `a+a+b`) take polynomial
 *   time (30 seconds for `.*.*.*x` on 1,000 characters). A repeat of a single
 *   character or class between characters it can't match (`bru+h`, `lo+l`,
 *   `ayo\s+wtf`) always takes a whole run, so backtracking into it fails at
 *   once, and it doesn't count toward the one. With at most one, a message costs at most
 *   about n² steps: a few milliseconds for Discord's longest messages.
 * - It can't match an empty message or almost every message.
 * And the bot only looks at the first `MATCH_TEXT_MAX` characters.
 */
import { phraseRegex } from "./phrase";

export const PATTERN_MAX = 200;
/** How long a "Build with AI" description can be: a short line like "clanker, clanka and plurals". */
export const PATTERN_REQUEST_MAX = 200;
/** Discord's longest message (with Nitro). Longer text is cut before matching. */
export const MATCH_TEXT_MAX = 4000;

export function patternFlags(matchCase = false) {
  return matchCase ? "u" : "iu";
}

export type PatternCheck = { ok: true; pattern: string } | { ok: false; error: string };

/** Check a pattern someone typed (or the AI wrote). The error is for people. */
export function checkPattern(input: string, matchCase = false): PatternCheck {
  const pattern = input.trim();
  if (!pattern) return { ok: false, error: "Type a pattern to look for." };
  if (pattern.length > PATTERN_MAX) return { ok: false, error: `Patterns can be up to ${PATTERN_MAX} characters.` };
  let regex: RegExp;
  try {
    regex = new RegExp(pattern, patternFlags(matchCase));
  } catch (error) {
    const reason = error instanceof Error ? error.message.replace(/^Invalid regular expression: \/.*\/\w*: /, "") : "";
    return { ok: false, error: `That isn't a valid pattern${reason ? ` (${reason})` : ""}.` };
  }
  let tree: Seq[];
  try {
    tree = parse(pattern);
  } catch (error) {
    return { ok: false, error: error instanceof PatternError ? error.message : "That isn't a valid pattern." };
  }
  const unsafe = safetyProblem(tree, matchCase);
  if (unsafe) return { ok: false, error: unsafe };
  if (regex.test("")) return { ok: false, error: "That pattern matches empty messages, so it would count every message." };
  if (ORDINARY.every((text) => regex.test(text))) {
    return { ok: false, error: "That pattern matches almost every message. Make it more specific." };
  }
  return { ok: true, pattern };
}

/** Everyday messages. A pattern that matches all of them is too broad to be useful. */
const ORDINARY = ["ok", "hey everyone", "see you tomorrow!", "lol", "123", "🙂"];

const compiled = new Map<string, RegExp>();

/** The pattern, compiled once. Throws if it doesn't compile. */
export function patternRegex(pattern: string, matchCase = false): RegExp {
  const key = `${patternFlags(matchCase)}/${pattern}`;
  let regex = compiled.get(key);
  if (!regex) {
    regex = new RegExp(pattern, patternFlags(matchCase));
    // Patterns come and go with edits; a small cache is plenty.
    if (compiled.size >= 500) compiled.clear();
    compiled.set(key, regex);
  }
  return regex;
}

export function matchesPattern(text: string, pattern: string, matchCase = false): boolean {
  try {
    return patternRegex(pattern, matchCase).test(text.slice(0, MATCH_TEXT_MAX));
  } catch {
    // Saved patterns are checked, so this shouldn't happen. Count nothing rather than crash.
    return false;
  }
}

/** What a phrase tracker looks for: its phrases, a pattern, or both. */
export type TrackerMatch = { phrases: string[]; pattern?: string | null; matchCase: boolean };

/**
 * Whether a message counts for a phrase tracker: if it says any phrase or
 * matches the pattern. Once per message, however many of them it matches.
 */
export function matchesTracker(text: string, tracker: TrackerMatch): boolean {
  if (tracker.phrases.some((phrase) => phraseRegex(phrase, tracker.matchCase).test(text))) return true;
  return !!tracker.pattern && matchesPattern(text, tracker.pattern, tracker.matchCase);
}

// ------------------------------------------------------------ parsing

class PatternError extends Error {}

/** One piece of a pattern, with how often it repeats. `source` is its text without the quantifier. */
type Item = {
  kind: "char" | "assert" | "look" | "group";
  source: string;
  /** "char" items made of plain characters (`a`, `\.`, `[!?]`): each one they match. */
  chars?: string[];
  /** "group" and "look" items: their alternatives. */
  alts?: Seq[];
  min: number;
  max: number;
};
/** One alternative: items in order. */
type Seq = Item[];

const SIMPLE_ESCAPES: Record<string, string> = { t: "\t", n: "\n", r: "\r", f: "\f", v: "\v", "0": "\0" };

/** Parse a pattern that already compiled, into alternatives. */
function parse(pattern: string): Seq[] {
  let i = 0;

  function alternatives(): Seq[] {
    const alts: Seq[] = [[]];
    while (i < pattern.length && pattern[i] !== ")") {
      if (pattern[i] === "|") {
        i++;
        alts.push([]);
        continue;
      }
      const item = atom();
      quantifier(item);
      alts[alts.length - 1].push(item);
    }
    return alts;
  }

  /** An escape outside a class. Returns the character it stands for, if it's a plain one. */
  function escape(): { kind: Item["kind"]; char?: string } {
    const c = pattern[i + 1];
    i += 2;
    if (c === "b" || c === "B") return { kind: "assert" };
    if (/[1-9]/.test(c) || c === "k") {
      throw new PatternError("Patterns can't use backreferences like \\1. Write the text out instead.");
    }
    if (c === "p" || c === "P") {
      i = pattern.indexOf("}", i) + 1;
      return { kind: "char" };
    }
    if ("dDwWsS".includes(c)) return { kind: "char" };
    if (c in SIMPLE_ESCAPES) return { kind: "char", char: SIMPLE_ESCAPES[c] };
    if (c === "c") {
      i++;
      return { kind: "char" };
    }
    if (c === "x") {
      i += 2;
      return { kind: "char", char: String.fromCharCode(parseInt(pattern.slice(i - 2, i), 16)) };
    }
    if (c === "u") {
      if (pattern[i] === "{") {
        const end = pattern.indexOf("}", i);
        const code = parseInt(pattern.slice(i + 1, end), 16);
        i = end + 1;
        return { kind: "char", char: String.fromCodePoint(code) };
      }
      i += 4;
      return { kind: "char", char: String.fromCharCode(parseInt(pattern.slice(i - 4, i), 16)) };
    }
    return { kind: "char", char: c };
  }

  /** A [class]. Lists its characters when it's a short list of plain ones. */
  function charClass(): string[] | undefined {
    i++; // [
    let chars: string[] | undefined = pattern[i] === "^" ? undefined : [];
    if (pattern[i] === "^") i++;
    let first = true;
    while (i < pattern.length && (pattern[i] !== "]" || first)) {
      first = false;
      let char: string | undefined;
      if (pattern[i] === "\\") {
        const c = pattern[i + 1];
        if ("dDwWsSpP".includes(c)) {
          chars = undefined;
          i += 2;
          if (c === "p" || c === "P") i = pattern.indexOf("}", i) + 1;
          continue;
        }
        char = escape().char;
      } else {
        char = String.fromCodePoint(pattern.codePointAt(i)!);
        i += char.length;
      }
      if (pattern[i] === "-" && pattern[i + 1] !== "]" && i + 1 < pattern.length) {
        i++;
        let to: string | undefined;
        if (pattern[i] === "\\") to = escape().char;
        else {
          to = String.fromCodePoint(pattern.codePointAt(i)!);
          i += to.length;
        }
        if (chars && char && to && to.codePointAt(0)! - char.codePointAt(0)! < 64) {
          for (let code = char.codePointAt(0)!; code <= to.codePointAt(0)!; code++) chars.push(String.fromCodePoint(code));
        } else chars = undefined;
      } else if (chars && char) chars.push(char);
      else chars = undefined;
    }
    i++; // ]
    return chars && chars.length > 0 && chars.length <= 64 ? chars : undefined;
  }

  function atom(): Item {
    const start = i;
    const c = pattern[i];
    const item = (kind: Item["kind"], extra: Partial<Item> = {}): Item => ({
      kind,
      source: pattern.slice(start, i),
      min: 1,
      max: 1,
      ...extra,
    });
    if (c === "(") {
      i++;
      let kind: Item["kind"] = "group";
      if (pattern[i] === "?") {
        const rest = pattern.slice(i);
        if (rest.startsWith("?:")) i += 2;
        else if (rest.startsWith("?=") || rest.startsWith("?!")) {
          kind = "look";
          i += 2;
        } else if (rest.startsWith("?<=") || rest.startsWith("?<!")) {
          kind = "look";
          i += 3;
        } else if (rest.startsWith("?<")) i = pattern.indexOf(">", i) + 1;
        else throw new PatternError("Patterns can't use that kind of group. Use (...) or (?:...).");
      }
      const alts = alternatives();
      i++; // )
      return item(kind, { alts });
    }
    if (c === "[") {
      const chars = charClass();
      return item("char", { chars });
    }
    if (c === "\\") {
      const { kind, char } = escape();
      return item(kind, char !== undefined ? { chars: [char] } : {});
    }
    if (c === "^" || c === "$") {
      i++;
      return item("assert");
    }
    if (c === ".") {
      i++;
      return item("char");
    }
    const char = String.fromCodePoint(pattern.codePointAt(i)!);
    i += char.length;
    return item("char", { chars: [char] });
  }

  function quantifier(item: Item) {
    const c = pattern[i];
    if (c === "*") [item.min, item.max] = [0, Infinity];
    else if (c === "+") [item.min, item.max] = [1, Infinity];
    else if (c === "?") [item.min, item.max] = [0, 1];
    else if (c === "{") {
      const match = /^\{(\d+)(,(\d*))?\}/.exec(pattern.slice(i));
      if (!match) return;
      item.min = Number(match[1]);
      item.max = match[2] === undefined ? item.min : match[3] ? Number(match[3]) : Infinity;
      i += match[0].length - 1;
    } else return;
    i++;
    if (pattern[i] === "?") i++; // lazy
  }

  const tree = alternatives();
  if (i < pattern.length) throw new PatternError("That isn't a valid pattern.");
  return tree;
}

// ------------------------------------------------------------ safety

const NESTED =
  "Patterns can't repeat a group that has its own repeats or choices inside, like (a+)+ or (a|b)+, since those can take forever to check. Try a class like [ab]+ instead.";
const TOO_OPEN =
  "Patterns can have only one open-ended repeat like .* or \\w+ (a letter repeat between other letters, like the o+ in lo+l, is fine). Two of them can take forever to check.";

/** Why a parsed pattern could be slow, or null when it's fine. */
function safetyProblem(tree: Seq[], matchCase: boolean): string | null {
  let open = 0;

  function walk(alts: Seq[], topLevel: boolean, insideRepeat: boolean): string | null {
    if (insideRepeat && alts.length > 1) return NESTED;
    for (const seq of alts) {
      for (const [index, item] of seq.entries()) {
        const repeats = item.max > 1;
        // Even an optional piece inside a repeated group makes it ambiguous: (a?a)+.
        if (insideRepeat && item.min !== item.max) return NESTED;
        if (item.alts) {
          const problem = walk(item.alts, false, insideRepeat || repeats);
          if (problem) return problem;
        }
        if (repeats && !(item.kind === "char" && givesNothingBack(seq, index, topLevel, matchCase))) open++;
      }
    }
    return null;
  }

  return walk(tree, true, false) ?? (open > 1 ? TOO_OPEN : null);
}

/**
 * A repeated character (or class) that sits between characters it can't match,
 * like the u in bru+h, so it always matches a whole run and backtracking into
 * it fails at once. Before it: the start of the pattern, or a required
 * character it can't match. After it: the end of the pattern, or the same.
 */
function givesNothingBack(seq: Seq, index: number, topLevel: boolean, matchCase: boolean): boolean {
  const repeated = new RegExp(`^(?:${seq[index].source})$`, patternFlags(matchCase));
  const disjoint = (item: Item | undefined) =>
    item !== undefined &&
    item.kind === "char" &&
    item.min >= 1 &&
    item.chars !== undefined &&
    // The flags handle case: with case ignored, o+ can match an O.
    item.chars.every((char) => !repeated.test(char));
  // Assertions before it don't use up text, so look past them.
  let before = index - 1;
  while (before >= 0 && (seq[before].kind === "assert" || seq[before].kind === "look")) before--;
  const startOk = before < 0 ? topLevel : disjoint(seq[before]);
  // After it, nothing at all: once it matches, the whole pattern has. An assertion could still fail.
  const next = seq[index + 1];
  const endOk = next === undefined ? topLevel : disjoint(next);
  return startOk && endOk;
}

/**
 * A phrase tracker's rule in a sentence, after "messages that": `say "ayo wtf"
 * or "bruh"`, `match /clank(a|er)s?/`, or both: `say "bruh", or match /…/`.
 * In Discord the pattern goes in code formatting, so its symbols aren't read
 * as markdown.
 */
export function matchText(tracker: { phrases: string[]; pattern?: string | null }, discord = false): string {
  const parts: string[] = [];
  if (tracker.phrases.length > 0) parts.push(`say ${tracker.phrases.map((p) => `"${p}"`).join(" or ")}`);
  if (tracker.pattern) {
    parts.push(discord ? `match \`${tracker.pattern.replace(/`/g, "'")}\`` : `match /${tracker.pattern}/`);
  }
  return parts.join(", or ");
}
