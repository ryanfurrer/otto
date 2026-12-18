import { describe, expect, test } from "vitest";
import { checkPattern, matchesPattern, matchesTracker, matchText, MATCH_TEXT_MAX } from "./pattern";

const ok = (pattern: string, matchCase = false) => {
  const result = checkPattern(pattern, matchCase);
  if (!result.ok) throw new Error(`${pattern}: ${result.error}`);
  return result.pattern;
};
const error = (pattern: string) => {
  const result = checkPattern(pattern);
  if (result.ok) throw new Error(`${pattern} should be refused`);
  return result.error;
};

describe("checkPattern", () => {
  test("accepts everyday patterns", () => {
    for (const pattern of [
      "\\bclank(a|er)s?\\b",
      "\\bclank(?:a|er|ers|as)\\b",
      "\\bbru+h\\b",
      "\\blo+l\\b",
      "\\bha(?:ha)+\\b",
      "\\b(?:lo+l|lmao+)\\b",
      "\\bayo\\s+wtf\\b",
      "\\bw+o+w+\\b",
      "\\bgg(?:s|wp)?\\b",
      "\\bskill issue\\b",
      "\\b[a-z]+ing\\b",
      "^!roll\\b",
      "(?<name>yo)+",
      "\\u{1F480}",
      "[💀☠]",
    ]) {
      ok(pattern);
    }
  });

  test("trims, and caps the length", () => {
    expect(ok("  \\bgg\\b ")).toBe("\\bgg\\b");
    expect(error("a".repeat(201))).toMatch(/up to 200/);
    expect(error("   ")).toMatch(/Type a pattern/);
  });

  test("refuses patterns that don't compile", () => {
    expect(error("clank(a|er")).toMatch(/isn't a valid pattern/);
    expect(error("[abc")).toMatch(/isn't a valid pattern/);
    expect(error("a{2,1}")).toMatch(/isn't a valid pattern/);
  });

  test("refuses nested repeats and repeated choices", () => {
    for (const pattern of ["(a+)+b", "(a*)*b", "(a|aa)+b", "(?:\\w+\\s?)*x", "(ab?)+c", "((ab)+)+", "(?:a{1,3})+x"]) {
      expect(error(pattern)).toMatch(/repeat a group/);
    }
  });

  test("refuses two open-ended repeats that can overlap", () => {
    for (const pattern of [".*.*x", "\\w+\\w+y", "a+a+b", ".*foo.*bar", "\\bclank\\w*\\b.*", "(?=.*a).*b"]) {
      expect(error(pattern)).toMatch(/only one open-ended repeat/);
    }
  });

  test("refuses backreferences", () => {
    expect(error("(a)\\1")).toMatch(/backreferences/);
    expect(error("(?<x>a)\\k<x>")).toMatch(/backreferences/);
  });

  test("refuses patterns that match everything", () => {
    expect(error("x?")).toMatch(/empty messages/);
    expect(error(".*")).toMatch(/empty messages/);
    expect(error("^")).toMatch(/empty messages/);
    expect(error(".")).toMatch(/almost every message/);
    expect(error("[^z]")).toMatch(/almost every message/);
  });

  test("case-sensitive patterns see case when checking overlap", () => {
    // o+O: with case ignored the repeat can match the O, so it's open-ended. Alone it's fine either way.
    ok("o+O", true);
    ok("o+O");
  });
});

describe("matching", () => {
  test("ignores case unless asked", () => {
    expect(matchesPattern("CLANKERS everywhere", "\\bclank(a|er)s?\\b")).toBe(true);
    expect(matchesPattern("CLANKERS everywhere", "\\bclank(a|er)s?\\b", true)).toBe(false);
    expect(matchesPattern("clankers everywhere", "\\bclank(a|er)s?\\b", true)).toBe(true);
  });

  test("clanka and clanker in one tracker", () => {
    const pattern = ok("\\bclank(a|er)s?\\b");
    const said = (text: string) => matchesTracker(text, { phrases: [], pattern, matchCase: false });
    expect(said("you clanka")).toBe(true);
    expect(said("dumb clanker")).toBe(true);
    expect(said("those clankas, man")).toBe(true);
    expect(said("Clankers!!")).toBe(true);
    expect(said("clank clank")).toBe(false);
    expect(said("clankerific")).toBe(false);
  });

  test("a message counts if it says a phrase or matches the pattern", () => {
    const both = { phrases: ["ayo wtf"], pattern: "\\bbru+h\\b", matchCase: false };
    expect(matchesTracker("ayo wtf", both)).toBe(true);
    expect(matchesTracker("bruuuh", both)).toBe(true);
    // Both at once is still one message: a yes, not a count of two.
    expect(matchesTracker("ayo wtf bruh", both)).toBe(true);
    expect(matchesTracker("hello", both)).toBe(false);
    // Only phrases, or only a pattern.
    expect(matchesTracker("ayo wtf", { phrases: ["ayo wtf"], pattern: null, matchCase: false })).toBe(true);
    expect(matchesTracker("bruh", { phrases: ["ayo wtf"], pattern: null, matchCase: false })).toBe(false);
    expect(matchesTracker("bruh", { phrases: [], pattern: "\\bbru+h\\b", matchCase: false })).toBe(true);
    expect(matchesTracker("ayo wtf", { phrases: [], pattern: "\\bbru+h\\b", matchCase: false })).toBe(false);
  });

  test("matchText says the phrases, the pattern, or both", () => {
    expect(matchText({ phrases: ["ayo wtf", "bruh"] })).toBe('say "ayo wtf" or "bruh"');
    expect(matchText({ phrases: [], pattern: "bru+h" })).toBe("match /bru+h/");
    expect(matchText({ phrases: ["ayo wtf"], pattern: "bru+h" })).toBe('say "ayo wtf", or match /bru+h/');
    expect(matchText({ phrases: ["ayo wtf"], pattern: "bru+h" }, true)).toBe('say "ayo wtf", or match `bru+h`');
  });

  test("a broken pattern counts nothing instead of throwing", () => {
    expect(matchesPattern("anything", "(")).toBe(false);
  });

  test("only the start of very long text is looked at", () => {
    expect(matchesPattern(`${"a".repeat(MATCH_TEXT_MAX)}bruh`, "bruh")).toBe(false);
    expect(matchesPattern(`${"a".repeat(MATCH_TEXT_MAX - 4)}bruh`, "bruh")).toBe(true);
  });

  test("allowed patterns stay fast on hostile messages", () => {
    const patterns = [
      ".*x",
      "\\bw+o+w+\\b",
      "\\b(?:lo+l|lmao+)\\b",
      "\\bha(?:ha)+\\b",
      "\\bayo\\s+wtf\\b",
      "\\b[a-z]+ing\\b",
      "o+O",
    ];
    const hostile = ["a", "w", "o", "lo", "ha", " ", "ayo ", "wow", "o"].map((s) => s.repeat(MATCH_TEXT_MAX / s.length) + "!");
    for (const pattern of patterns) {
      ok(pattern);
      for (const text of hostile) {
        const started = performance.now();
        matchesPattern(text, pattern);
        expect(performance.now() - started, `${pattern} on ${text.slice(0, 8)}…`).toBeLessThan(250);
      }
    }
  });
});
