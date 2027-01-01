import { describe, expect, test } from "vitest";
import {
  cleanAlternatives,
  cleanTriggers,
  matchReply,
  pickVariant,
  REPLY_LIMITS,
  replyVariants,
  sliceUnits,
  splitPhrases,
} from "./replies";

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

describe("phrases and links", () => {
  const sets = (trigger: string, text: string) => matchReply(text, [{ triggers: [trigger], enabled: true }]) !== null;

  test("a word inside a link doesn't set a reply off", () => {
    expect(sets("goose", "https://tenor.com/view/angry-goose-gif-1")).toBe(false);
    expect(sets("goose", "goose https://example.com/a")).toBe(true);
  });

  test("a phrase that is an address still finds its links", () => {
    expect(sets("https://discord.gg", "join https://discord.gg/abc")).toBe(true);
    expect(sets("discord.gg", "join https://discord.gg/abc")).toBe(true);
    expect(sets("discord.gg", "join us")).toBe(false);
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

describe("pickVariant", () => {
  test("one variation, or none, is always the first", () => {
    expect(pickVariant(1, undefined)).toBe(0);
    expect(pickVariant(1, 0, () => 0.99)).toBe(0);
    expect(pickVariant(0, undefined)).toBe(0);
  });

  test("never the one sent last, and every other one can come up", () => {
    for (let count = 2; count <= REPLY_LIMITS.variants; count++) {
      for (let last = 0; last < count; last++) {
        const seen = new Set<number>();
        // Every value `random` could land on, from just above 0 to just under 1.
        for (let step = 0; step < count * 4; step++) {
          const picked = pickVariant(count, last, () => (step + 0.5) / (count * 4));
          expect(picked).not.toBe(last);
          expect(picked).toBeGreaterThanOrEqual(0);
          expect(picked).toBeLessThan(count);
          seen.add(picked);
        }
        expect(seen.size).toBe(count - 1);
      }
    }
  });

  test("the first pick (nothing sent yet) can be any of them", () => {
    const seen = new Set(Array.from({ length: 12 }, (_, i) => pickVariant(3, undefined, () => (i + 0.5) / 12)));
    expect([...seen].sort()).toEqual([0, 1, 2]);
  });

  test("a remembered index that no longer exists is ignored", () => {
    // The reply was edited down to 2 variations since index 5 went out.
    expect(pickVariant(2, 5, () => 0.99)).toBe(1);
    expect(pickVariant(2, -1, () => 0)).toBe(0);
    expect(pickVariant(2, 1.5, () => 0)).toBe(0);
  });
});

describe("replyVariants and cleanAlternatives", () => {
  test("the reply is the first variation, and rows without alternatives have just it", () => {
    expect(replyVariants({ reply: "a" })).toEqual(["a"]);
    expect(replyVariants({ reply: "a", alternatives: ["b", "c"] })).toEqual(["a", "b", "c"]);
  });

  test("trims, drops empty ones and repeats, and repeats of the first reply", () => {
    expect(cleanAlternatives("Hi", [" Hello ", "", "  ", "Hello", "Hi", " Hi ", "Hey"])).toEqual({
      ok: true,
      value: ["Hello", "Hey"],
    });
  });

  test("9 alternatives plus the first is the most", () => {
    const nine = Array.from({ length: 9 }, (_, i) => `variation ${i}`);
    expect(cleanAlternatives("first", nine)).toEqual({ ok: true, value: nine });
    const result = cleanAlternatives("first", [...nine, "one more"]);
    expect(result).toEqual({ ok: false, message: "A reply can have 10 variations at most." });
  });

  test("a variation over the Discord limit is refused, saying which", () => {
    const long = "a".repeat(REPLY_LIMITS.reply + 1);
    const result = cleanAlternatives("first", ["fine", long]);
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.message).toMatch(/Reply 3 is 2001/);
    expect(cleanAlternatives("first", ["a".repeat(REPLY_LIMITS.reply)]).ok).toBe(true);
  });
});
