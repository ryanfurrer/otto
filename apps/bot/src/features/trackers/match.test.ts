import { describe, expect, test } from "vitest";
import { matchMessage } from "./match";

/** 🤖 Clanker: a phrase and a pattern. */
const clanker = { id: "clanker", phrases: ["clanker"], pattern: "\\bclanka\\b", matchCase: false };
/** 😂 Bruh: only a pattern. */
const bruh = { id: "bruh", phrases: [], pattern: "\\bbru+h\\b", matchCase: false };
/** 💀 Skull, an emoji use tracker. */
const skullKeys = ["💀", "😭"];

describe("matching a message", () => {
  test("counts phrase trackers and emoji use from the same message", () => {
    expect(matchMessage("that clanka is wild 💀💀", [clanker, bruh], skullKeys)).toEqual({
      trackerIds: ["clanker"],
      emojis: ["💀"],
    });
    expect(matchMessage("bruuuh 😭", [clanker, bruh], skullKeys)).toEqual({ trackerIds: ["bruh"], emojis: ["😭"] });
  });

  test("counts a phrase tracker once, even when a phrase and the pattern both match", () => {
    expect(matchMessage("clanker clanka", [clanker], [])).toEqual({ trackerIds: ["clanker"], emojis: [] });
  });

  test("finds nothing when nothing matches", () => {
    expect(matchMessage("hello there", [clanker, bruh], skullKeys)).toEqual({ trackerIds: [], emojis: [] });
  });

  test("keeps case rules per tracker", () => {
    const exact = { ...bruh, matchCase: true };
    expect(matchMessage("BRUH 💀", [exact], skullKeys)).toEqual({ trackerIds: [], emojis: ["💀"] });
  });
});
