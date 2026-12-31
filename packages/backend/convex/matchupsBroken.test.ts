/** Matchups are in beta: whatever goes wrong when they're read, trackers keep counting and every board stays up. */
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { api } from "./_generated/api";
import { addGuild, newBackend } from "./test.setup";

vi.mock("./lib/matchups", async (original) => ({
  ...(await original<typeof import("./lib/matchups")>()),
  shownMatchups: async () => {
    throw new Error("Matchups are broken");
  },
}));

const SECRET = "test-bot-secret";
const manager = { secret: SECRET, userId: "boss", isAdmin: true, roleIds: [] };

beforeEach(() => {
  vi.stubEnv("BOT_SECRET", SECRET);
  vi.useFakeTimers();
  vi.spyOn(console, "error").mockImplementation(() => {});
});
afterEach(() => {
  vi.unstubAllEnvs();
  vi.useRealTimers();
  vi.restoreAllMocks();
});

test("with matchups broken, trackers still count, keep their commands, and show on every board", async () => {
  const t = newBackend();
  const guildId = await addGuild(t);
  const create = (name: string, emoji: string) =>
    t.mutation(api.trackers.create, { guildId, bot: manager, name, emoji });
  const kudos = await create("Kudos", "🙌");
  const penalties = await create("Penalties", "🚩");
  await t.mutation(api.matchups.create, {
    guildId,
    bot: manager,
    name: "Karma",
    emoji: "🆚",
    firstTrackerId: kudos._id,
    secondTrackerId: penalties._id,
    secondWeight: 1,
  });
  await expect(t.query(api.matchups.liveForBot, { secret: SECRET })).rejects.toThrow("Matchups are broken");

  const { counted } = await t.mutation(api.trackers.recordReaction, {
    secret: SECRET,
    guildId,
    emoji: "🙌",
    messageId: "m1",
    channelId: "c1",
    reactor: { userId: "maya", isAdmin: false, roleIds: [] },
    targetId: "sam",
    profiles: [],
  });
  expect(counted).toHaveLength(1);

  const live = await t.query(api.trackers.liveForBot, { secret: SECRET });
  expect(live[0].trackers.map((x) => x.key)).toEqual(["kudos", "penalties"]);

  const board = await t.query(api.leaderboards.get, { botSecret: SECRET, guildId, tracker: "kudos", period: "all" });
  expect(board.entries).toMatchObject([{ userId: "sam", count: 1 }]);

  const stats = await t.query(api.leaderboards.userStats, { botSecret: SECRET, guildId, userId: "sam" });
  expect(stats.stats.map((s) => s.counts.all)).toEqual([1, 0]);
  expect(stats.matchups).toEqual([]);

  const help = await t.query(api.help.forGuild, { secret: SECRET, guildId });
  expect(help).toMatchObject({ trackers: [{ key: "kudos" }, { key: "penalties" }], matchups: [] });

  await t.run(async (ctx) => {
    const guild = await ctx.db.query("guilds").first();
    await ctx.db.patch(guild!._id, { leaderboardVisibility: "public" });
  });
  expect(await t.query(api.leaderboards.leaderboardGuild, { guildId })).toMatchObject({
    trackers: [{ key: "kudos" }, { key: "penalties" }],
    matchups: [],
  });
  expect(await t.query(api.leaderboards.preview, { guildId, tracker: "karma" })).toMatchObject({
    board: { tracker: { key: "kudos" } },
  });
});
