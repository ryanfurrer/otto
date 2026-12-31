/** Matchups: two trackers side by side, with everyone on whichever side they have more points. */
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { api } from "./_generated/api";
import type { Id } from "./_generated/dataModel";
import { addGuild, newBackend, signIn } from "./test.setup";

const SECRET = "test-bot-secret";
const manager = { secret: SECRET, userId: "boss", isAdmin: true, roleIds: [] };
type Backend = ReturnType<typeof newBackend>;

beforeEach(() => {
  vi.stubEnv("BOT_SECRET", SECRET);
  vi.useFakeTimers();
  vi.setSystemTime(new Date("2026-12-14T18:00:00Z"));
});
afterEach(() => {
  vi.unstubAllEnvs();
  vi.useRealTimers();
});

/** Kudos and Penalties, with everyone's all-time counts as [kudos, penalties]. */
async function setUp(counts: Record<string, [number, number]> = {}) {
  const t = newBackend();
  const guildId = await addGuild(t);
  const add = async (name: string, emoji: string) => {
    const { _id } = await t.mutation(api.trackers.create, { guildId, bot: manager, name, emoji });
    return _id;
  };
  const kudos = await add("Kudos", "🙌");
  const penalties = await add("Penalties", "🚩");
  await t.run(async (ctx) => {
    for (const [userId, both] of Object.entries(counts)) {
      for (const [i, trackerId] of [kudos, penalties].entries()) {
        if (both[i] === 0) continue;
        await ctx.db.insert("trackerTotals", { guildId, trackerId, period: "all", bucket: "all", userId, count: both[i] });
      }
    }
  });
  const create = (fields: { name?: string; first?: Id<"trackers">; second?: Id<"trackers">; secondWeight?: number } = {}) =>
    t.mutation(api.matchups.create, {
      guildId,
      bot: manager,
      name: fields.name ?? "Karma",
      emoji: "🆚",
      firstTrackerId: fields.first ?? kudos,
      secondTrackerId: fields.second ?? penalties,
      secondWeight: fields.secondWeight ?? 1,
    });
  return { t, guildId, kudos, penalties, create };
}

const board = (t: Backend, guildId: string, period: "all" | "week" = "all") =>
  t.query(api.leaderboards.matchup, { botSecret: SECRET, guildId, matchup: "karma", period });

const listed = (side: { entries: { rank: number; userId: string; lead: number }[] }) =>
  side.entries.map((e) => `${e.rank}. ${e.userId} ${e.lead}`);

test("everyone lands on the side they have more of, ranked by how far, with people in the middle counted", async () => {
  const { t, guildId, create } = await setUp({
    sam: [14, 3],
    maya: [8, 0],
    theo: [11, 3],
    jo: [1, 5],
    kit: [0, 2],
    even: [4, 4],
  });
  await create();
  const result = await board(t, guildId);
  expect(listed(result.first)).toEqual(["1. sam 11", "2. theo 8", "2. maya 8"]);
  expect(listed(result.second)).toEqual(["1. jo 4", "2. kit 2"]);
  expect(result.even).toBe(1);
  expect([result.first.total, result.second.total]).toEqual([38, 17]);
});

test("a heavier second tracker moves people across, and an edit applies right away", async () => {
  const { t, guildId, create } = await setUp({ sam: [5, 2] });
  const { matchupId } = await create();
  expect(listed((await board(t, guildId)).first)).toEqual(["1. sam 3"]);
  await t.mutation(api.matchups.update, { guildId, bot: manager, matchupId, secondWeight: 3 });
  const heavier = await board(t, guildId);
  expect(listed(heavier.second)).toEqual(["1. sam 1"]);
  expect(heavier.second).toMatchObject({ total: 2, points: 6 });
  const stats = await t.query(api.leaderboards.userStats, { botSecret: SECRET, guildId, userId: "sam" });
  expect(stats.matchups[0].leads.all).toEqual({ side: "second", lead: 1 });
});

test("each period only uses that period's counts", async () => {
  const { t, guildId, create } = await setUp({ sam: [5, 0] });
  await create();
  expect(await board(t, guildId, "week")).toMatchObject({ first: { entries: [], total: 0 }, second: { entries: [] }, even: 0 });
});

test("people hidden from leaderboards aren't listed and don't take a rank", async () => {
  const { t, guildId, create } = await setUp({ "1000": [9, 0], sam: [5, 0] });
  const { userId } = await signIn(t, { discordId: "1000" });
  await t.run((ctx) => ctx.db.patch(userId, { hideFromLeaderboards: true }));
  await create();
  expect(listed((await board(t, guildId)).first)).toEqual(["1. sam 5"]);
});

test("turning off the matchup or either tracker takes it off every board, and back on brings it back", async () => {
  const { t, guildId, kudos, create } = await setUp({ sam: [5, 0] });
  const { matchupId } = await create();
  const shown = async () => (await t.query(api.help.forGuild, { secret: SECRET, guildId }))!.matchups.length;
  const setTracker = (enabled: boolean) =>
    t.mutation(api.trackers.update, { guildId, bot: manager, trackerId: kudos, enabled });

  await setTracker(false);
  expect(await shown()).toBe(0);
  expect((await t.query(api.matchups.liveForBot, { secret: SECRET }))[0].matchups).toEqual([]);
  await expect(board(t, guildId)).rejects.toThrow('No matchup called \\"karma\\"');
  expect((await t.query(api.matchups.list, { guildId, bot: manager }))[0].waitingFor).toEqual(["Kudos"]);
  await setTracker(true);
  expect(await shown()).toBe(1);
  expect((await t.query(api.matchups.liveForBot, { secret: SECRET }))[0].matchups).toMatchObject([{ key: "karma" }]);
  await t.mutation(api.matchups.update, { guildId, bot: manager, matchupId, enabled: false });
  expect(await shown()).toBe(0);
});

test("deleting a tracker deletes its matchups, and deleting a matchup keeps both trackers' counts", async () => {
  const { t, guildId, kudos, create } = await setUp({ sam: [5, 2] });
  const { matchupId } = await create();
  await t.mutation(api.matchups.remove, { guildId, bot: manager, matchupId });
  const totals = await t.run((ctx) => ctx.db.query("trackerTotals").collect());
  expect(totals).toHaveLength(2);

  await create();
  await t.mutation(api.trackers.remove, { guildId, bot: manager, trackerId: kudos });
  expect(await t.query(api.matchups.list, { guildId, bot: manager })).toEqual([]);
});

test("deleting a server's data takes its matchups, and restoring brings them back with their counts", async () => {
  const { t, guildId, create } = await setUp({ sam: [5, 2] });
  await create();
  await t.mutation(api.guildData.deleteData, { guildId, bot: manager });
  expect(await t.query(api.matchups.list, { guildId, bot: manager })).toEqual([]);
  const deletion = (await t.query(api.guildData.pendingDeletion, { guildId, bot: manager }))!;
  await t.mutation(api.guildData.restoreData, { guildId, bot: manager, deletionId: deletion._id });
  expect(listed((await board(t, guildId)).first)).toEqual(["1. sam 3"]);
});

test("trackers and matchups never share a command, in either direction", async () => {
  const { t, guildId, create } = await setUp();
  expect((await create({ name: "Kudos" })).key).toBe("kudos-2");
  await create({ name: "Karma" });
  const tracker = await t.mutation(api.trackers.create, { guildId, bot: manager, name: "Karma", emoji: "⭐" });
  expect(tracker.key).toBe("karma-2");
  expect((await create({ name: "Feedback" })).key).toBe("feedback-2");
});

test("a matchup needs two different trackers from its own server and a whole-number worth", async () => {
  const { t, kudos, create } = await setUp();
  await expect(create({ second: kudos })).rejects.toThrow("Pick two different trackers.");
  await expect(create({ secondWeight: 1.5 })).rejects.toThrow("whole number");
  await expect(create({ secondWeight: 0 })).rejects.toThrow("whole number");
  const other = await addGuild(t, "g2");
  const foreign = await t.mutation(api.trackers.create, { guildId: other, bot: manager, name: "Theirs", emoji: "⭐" });
  await expect(create({ second: foreign._id })).rejects.toThrow("That tracker doesn't exist anymore.");
});

test("only the server's admins can make, change or delete one", async () => {
  const { t, guildId, kudos, penalties, create } = await setUp();
  const { matchupId } = await create();
  const other = await addGuild(t, "g2");
  const member = { ...manager, userId: "member", isAdmin: false };
  const sides = { firstTrackerId: kudos, secondTrackerId: penalties, secondWeight: 1 };
  await expect(t.mutation(api.matchups.create, { guildId, bot: member, name: "X", emoji: "🆚", ...sides })).rejects.toThrow();
  await expect(t.query(api.matchups.preview, { guildId, bot: member, ...sides })).rejects.toThrow();
  await expect(t.mutation(api.matchups.update, { guildId, matchupId, enabled: false })).rejects.toThrow();
  await expect(t.mutation(api.matchups.remove, { guildId: other, bot: manager, matchupId })).rejects.toThrow(
    "That matchup doesn't exist anymore.",
  );
});

test("a private server's matchup is as private as its leaderboards", async () => {
  const { t, guildId, create } = await setUp({ sam: [5, 0] });
  await create();
  const asVisitor = () => t.query(api.leaderboards.matchup, { guildId, matchup: "karma", period: "all" });
  expect((await asVisitor()).first.members).toBe(1);
  await t.run(async (ctx) => {
    const guild = await ctx.db.query("guilds").first();
    await ctx.db.patch(guild!._id, { leaderboardVisibility: "members" });
  });
  await expect(asVisitor()).rejects.toThrow("Sign in to see this leaderboard.");
});

test("a shared link to a matchup previews both scores and leaders, not the first tracker's board", async () => {
  const { t, guildId, create } = await setUp({ sam: [14, 3], maya: [8, 0], jo: [1, 5] });
  await create();
  const preview = await t.query(api.leaderboards.preview, { guildId, tracker: "karma" });
  expect(preview).toMatchObject({
    board: {
      tracker: { key: "karma", name: "Karma" },
      sides: [
        { name: "Kudos", total: 23, leader: { lead: 11 } },
        { name: "Penalties", total: 8, leader: { lead: 4 } },
      ],
    },
  });
});
