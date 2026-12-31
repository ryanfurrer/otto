import { expect, test } from "vitest";
import { leadsLine, matchupEmbed } from "./matchups";

const side = (key: string, name: string, emojiDisplay: string) => ({ key, name, emojiDisplay, emojiImageUrl: undefined });
const matchup = {
  key: "karma",
  name: "Karma",
  description: undefined,
  emojiDisplay: "⚖️",
  emojiImageUrl: undefined,
  secondWeight: 3,
  first: side("kudos", "Kudos", "🙌"),
  second: side("penalties", "Penalties", "🚩"),
};
type Board = Parameters<typeof matchupEmbed>[0];
const entry = (userId: string, first: number, second: number, lead: number) => ({
  rank: 1,
  userId,
  first,
  second,
  lead,
  displayName: userId,
  username: undefined,
  avatarUrl: undefined,
});
const board: Board = {
  matchup,
  period: "all",
  bucket: "all",
  label: "All time",
  leaderboardVisibility: "public",
  first: { total: 21, points: 21, members: 1, entries: [entry("sam", 20, 1, 17)] },
  second: { total: 1, points: 3, members: 0, entries: [] },
  even: 1,
};
const text = (b: Board) => JSON.stringify(matchupEmbed(b, "https://otto.test/hub/1").toJSON());

test("the command shows both sides, what the second tracker is worth, and an empty side as empty", () => {
  const embed = matchupEmbed(board, "https://otto.test/hub/1").toJSON();
  expect(embed.description).toContain("Each 🚩 counts as 3 🙌");
  expect(embed.fields?.[0]).toMatchObject({ name: "Ahead for Kudos", value: expect.stringContaining("<@sam> by **17**") });
  expect(embed.fields?.[1]).toMatchObject({ name: "Ahead for Penalties", value: "Nobody yet." });
});

test("a server whose leaderboards are for admins only gets no dashboard link", () => {
  expect(text(board)).toContain("https://otto.test/hub/1");
  expect(text({ ...board, leaderboardVisibility: "managers" })).not.toContain("https://otto.test");
});

test("five people with the longest custom emoji still fit in a Discord field", () => {
  const long = `<:${"x".repeat(32)}:${"1".repeat(20)}>`;
  const entries = Array.from({ length: 5 }, () => entry("1".repeat(20), 123456, 123456, 123456));
  const full = { ...board, matchup: { ...matchup, first: side("a", "A", long), second: side("b", "B", long) } };
  expect(() => matchupEmbed({ ...full, first: { ...board.first, entries } }, "https://otto.test")).not.toThrow();
});

test("/stats says which side someone is on, or that they're even", () => {
  const lead = { side: "second" as const, lead: 3 };
  const even = { side: null, lead: 0 };
  const line = leadsLine({ matchup, leads: { day: lead, week: even, month: even, year: even, all: even } });
  expect(line).toContain("**3** ahead for Penalties today, even this week");
});
