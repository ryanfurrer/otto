import { describe, expect, test } from "vitest";
import { cleanTriggers, matchReply, REPLY_LIMITS, sliceUnits, splitPhrases } from "./replies";

describe("cleanTriggers", () => {
  test("caps at the phrase limit, keeping the first ones", () => {
    const many = Array.from({ length: REPLY_LIMITS.triggers + 15 }, (_, i) => `phrase ${i}`);
    const clean = cleanTriggers(many);
    expect(clean).toHaveLength(REPLY_LIMITS.triggers);
    expect(clean[0]).toBe("phrase 0");
    expect(clean.at(-1)).toBe(`phrase ${REPLY_LIMITS.triggers - 1}`);
  });

  test("trims and dedupes by how phrases match, even with many", () => {
    const clean = cleanTriggers(["  Artist   role ", "artist role!", "ARTIST ROLE", "", "   ", "gm", "Gm?"]);
    expect(clean).toEqual(["Artist role", "gm"]);
  });

  test("duplicates don't use up the cap", () => {
    const input = [...Array.from({ length: 30 }, () => "same"), ...Array.from({ length: 30 }, (_, i) => `p${i}`)];
    expect(cleanTriggers(input)).toHaveLength(REPLY_LIMITS.triggers);
    expect(cleanTriggers(input)[0]).toBe("same");
  });

  test("a long phrase is cut to its limit without splitting an emoji", () => {
    const long = `${"a".repeat(REPLY_LIMITS.trigger - 1)}🙂 and more`;
    const [phrase] = cleanTriggers([long]);
    expect(phrase).toHaveLength(REPLY_LIMITS.trigger - 1);
    expect(phrase).toBe("a".repeat(REPLY_LIMITS.trigger - 1));
  });
});

describe("matching with many phrases", () => {
  test("the last of 25 phrases still matches", () => {
    const triggers = Array.from({ length: REPLY_LIMITS.triggers }, (_, i) => `phrase number ${i} here`);
    const replies = [{ triggers, enabled: true }];
    expect(matchReply("hey, phrase number 24 here please", replies)?.trigger).toBe("phrase number 24 here");
    expect(matchReply("phrase number 25 here", replies)).toBeNull();
  });
});

describe("splitPhrases", () => {
  test("splits on commas and new lines", () => {
    expect(splitPhrases("artist role, get artist\nhow to be an artist\r\nart perms")).toEqual([
      "artist role",
      "get artist",
      "how to be an artist",
      "art perms",
    ]);
  });

  test("tidies spaces and drops empty pieces", () => {
    expect(splitPhrases("  one   two ,, \n\n , three,")).toEqual(["one two", "three"]);
  });

  test("one phrase stays one phrase, and nothing gives nothing", () => {
    expect(splitPhrases("what are the rules")).toEqual(["what are the rules"]);
    expect(splitPhrases(" , \n ")).toEqual([]);
  });
});

describe("sliceUnits and the reply length", () => {
  test("leaves short text alone", () => {
    expect(sliceUnits("hello", 10)).toBe("hello");
  });

  test("cuts by UTF-16 code units", () => {
    expect(sliceUnits("abcdef", 3)).toBe("abc");
  });

  test("never leaves half an emoji", () => {
    // 🙂 is two code units: cutting after the first would leave a lone surrogate.
    expect(sliceUnits("ab🙂cd", 3)).toBe("ab");
    expect(sliceUnits("ab🙂cd", 4)).toBe("ab🙂");
  });

  test("emoji count as code units, the way Discord counts", () => {
    expect("🙂".length).toBe(2);
    expect("🧑‍💻".length).toBe(5);
    expect("<:kudos:123456789012345678>".length).toBe(27);
  });
});
