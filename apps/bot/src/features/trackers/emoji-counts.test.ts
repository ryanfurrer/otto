import { describe, expect, test } from "vitest";
import { emojiCounts, emojiTotalsLine } from "./emoji-counts";

const emojis = [
  { emoji: "🙌", emojiDisplay: "🙌" },
  { emoji: "clap:1", emojiDisplay: "<:clap:1>" },
];

describe("emoji counts", () => {
  test("follow the tracker's order and leave out emoji with no uses", () => {
    expect(emojiCounts(emojis, [{ emoji: "clap:1", count: 3 }, { emoji: "🙌", count: 5 }])).toBe("🙌 5  <:clap:1> 3");
    expect(emojiCounts(emojis, [{ emoji: "clap:1", count: 3 }])).toBe("<:clap:1> 3");
  });

  test("are empty with no counts", () => {
    expect(emojiCounts(emojis, undefined)).toBe("");
    expect(emojiCounts(emojis, null)).toBe("");
    expect(emojiCounts(emojis, [])).toBe("");
  });
});

describe("the totals line", () => {
  test("shows each emoji across everyone", () => {
    expect(emojiTotalsLine(emojis, [{ emoji: "🙌", count: 412 }, { emoji: "clap:1", count: 98 }])).toBe(
      "-# 🙌 412  <:clap:1> 98 across everyone",
    );
  });

  test("is left out when the board has no totals, like a past period", () => {
    expect(emojiTotalsLine(emojis, null)).toBe("");
    expect(emojiTotalsLine(emojis, undefined)).toBe("");
    expect(emojiTotalsLine(emojis, [])).toBe("");
  });

  test("is left out for one emoji", () => {
    expect(emojiTotalsLine([emojis[0]!], [{ emoji: "🙌", count: 4 }])).toBe("");
  });
});
