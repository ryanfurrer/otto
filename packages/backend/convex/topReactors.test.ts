/**
 * "Show top reactors": a reaction tracker's "Top reactors" leaderboard, ranking who
 * reacted the most (counted reactions). Off by default; turning it on counts past
 * reactions in the background and new ones as they happen.
 */
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { api, internal } from "./_generated/api";
import type { Id } from "./_generated/dataModel";
import { addGuild, newBackend } from "./test.setup";

const SECRET = "test-bot-secret";
beforeEach(() => {
  vi.stubEnv("BOT_SECRET", SECRET);
  vi.useFakeTimers();
  // A Monday afternoon in Chicago.
  vi.setSystemTime(new Date("2026-12-14T18:00:00Z"));
});
afterEach(() => {
  vi.unstubAllEnvs();
  vi.useRealTimers();
});

type Backend = ReturnType<typeof newBackend>;
type Period = "day" | "week" | "month" | "year" | "all";

/** 🙌 Kudos, counting 🙌 and 👏. */
async function addKudos(t: Backend, guildId: string) {
  return await t.run((ctx) =>
    ctx.db.insert("trackers", {
      guildId,
      key: "kudos",
      name: "Kudos",
      kind: "reaction",
      emoji: "🙌",
      emojiDisplay: "🙌",
      extraEmojis: [{ emoji: "👏", emojiDisplay: "👏" }],
      access: "everyone",
      roleIds: [],
      allowSelf: false,
      enabled: true,
      createdAt: 0,
    }),
  );
}

const react = (t: Backend, guildId: string, emoji: string, reactorId: string, messageId = "m1", targetId = "author") =>
  t.mutation(api.trackers.recordReaction, {
    secret: SECRET,
    guildId,
    emoji,
    messageId,
    channelId: "c1",
    reactor: { userId: reactorId, isAdmin: false, roleIds: [] },
    targetId,
    profiles: [],
  });

const unreact = (t: Backend, guildId: string, emoji: string, reactorId: string, messageId = "m1") =>
  t.mutation(api.trackers.removeReaction, { secret: SECRET, guildId, emoji, messageId, reactorId });

const manager = { secret: SECRET, userId: "boss", isAdmin: true, roleIds: [] };

/** Turn "Show top reactors" on or off, as a manager. Doesn't run the background job. */
const setTopReactors = (t: Backend, guildId: string, trackerId: Id<"trackers">, showTopReactors: boolean) =>
  t.mutation(api.trackers.update, { guildId, bot: manager, trackerId, showTopReactors });

const runJobs = (t: Backend) => t.finishAllScheduledFunctions(vi.runAllTimers);

const board = (t: Backend, guildId: string, view: "top" | "reactors", period: Period = "all", date?: string) =>
  t.query(api.leaderboards.get, { botSecret: SECRET, guildId, tracker: "kudos", period, date, view });

/** "id: count" for each row, for short asserts. Ties (in any order on the board) sort by id. */
const counts = (b: Awaited<ReturnType<typeof board>>) =>
  [...b.entries]
    .sort((x, y) => y.count - x.count || x.userId.localeCompare(y.userId))
    .map((e) => `${e.userId}: ${e.count}`);

const sorted = (emojis: { emoji: string; count: number }[] | undefined) =>
  [...(emojis ?? [])].sort((a, b) => a.emoji.localeCompare(b.emoji));

const reactorRows = (t: Backend, trackerId: Id<"trackers">) =>
  t.run((ctx) =>
    ctx.db
      .query("trackerReactorTotals")
      .withIndex("by_tracker", (q) => q.eq("trackerId", trackerId))
      .collect(),
  );

test("it's off by default: no Top reactors rows, and asking for them shows who got them", async () => {
  const t = newBackend();
  const guildId = await addGuild(t);
  const kudos = await addKudos(t, guildId);
  await react(t, guildId, "🙌", "fan");

  expect(await reactorRows(t, kudos)).toEqual([]);
  const b = await board(t, guildId, "reactors");
  expect(b.view).toBe("top");
  expect(b.tracker.showTopReactors).toBe(false);
  expect(counts(b)).toEqual(["author: 1"]);
});

test("turning it on counts past reactions, then new ones as they happen", async () => {
  const t = newBackend();
  const guildId = await addGuild(t);
  const kudos = await addKudos(t, guildId);
  await react(t, guildId, "🙌", "fan1", "m1");
  await react(t, guildId, "🙌", "fan1", "m2");
  await react(t, guildId, "🙌", "fan2", "m1");

  await setTopReactors(t, guildId, kudos, true);
  expect((await board(t, guildId, "reactors")).catchingUp).toBe(true);
  await runJobs(t);

  let b = await board(t, guildId, "reactors");
  expect(b.view).toBe("reactors");
  expect(b.catchingUp).toBe(false);
  expect(counts(b)).toEqual(["fan1: 2", "fan2: 1"]);
  // Who got them is unchanged.
  expect(counts(await board(t, guildId, "top"))).toEqual(["author: 3"]);

  await react(t, guildId, "🙌", "fan2", "m3");
  await react(t, guildId, "🙌", "fan2", "m4");
  b = await board(t, guildId, "reactors");
  expect(counts(b)).toEqual(["fan2: 3", "fan1: 2"]);

  await unreact(t, guildId, "🙌", "fan2", "m4");
  await unreact(t, guildId, "🙌", "fan1", "m1");
  expect(counts(await board(t, guildId, "reactors"))).toEqual(["fan2: 2", "fan1: 1"]);
});

test("each reactor's breakdown shows which emoji they used", async () => {
  const t = newBackend();
  const guildId = await addGuild(t);
  const kudos = await addKudos(t, guildId);
  // Past: both emoji on one message counts once, and once each in the breakdown.
  await react(t, guildId, "🙌", "fan", "m1");
  await react(t, guildId, "👏", "fan", "m1");
  await setTopReactors(t, guildId, kudos, true);
  await runJobs(t);
  // Live: the same again on another message.
  await react(t, guildId, "👏", "fan", "m2");
  await react(t, guildId, "🙌", "fan", "m2");

  let [entry] = (await board(t, guildId, "reactors")).entries;
  expect(entry.count).toBe(2);
  expect(sorted(entry.emojis)).toEqual([
    { emoji: "👏", count: 2 },
    { emoji: "🙌", count: 2 },
  ]);

  // Taking one emoji off keeps the count; taking both off uncounts it.
  await unreact(t, guildId, "🙌", "fan", "m2");
  [entry] = (await board(t, guildId, "reactors")).entries;
  expect(entry.count).toBe(2);
  expect(sorted(entry.emojis)).toEqual([
    { emoji: "👏", count: 2 },
    { emoji: "🙌", count: 1 },
  ]);
  await unreact(t, guildId, "👏", "fan", "m2");
  [entry] = (await board(t, guildId, "reactors")).entries;
  expect(entry.count).toBe(1);
  expect(sorted(entry.emojis)).toEqual([
    { emoji: "👏", count: 1 },
    { emoji: "🙌", count: 1 },
  ]);
});

test("Top reactors counts land in the same days, weeks and months as the rest", async () => {
  // Wednesday of the week before (counted by the job).
  vi.setSystemTime(new Date("2026-12-09T18:00:00Z"));
  const t = newBackend();
  const guildId = await addGuild(t);
  const kudos = await addKudos(t, guildId);
  await react(t, guildId, "🙌", "fan1", "m1");
  await react(t, guildId, "🙌", "fan2", "m1");
  // Monday (the job runs, then fan2 reacts live).
  vi.setSystemTime(new Date("2026-12-14T18:00:00Z"));
  await react(t, guildId, "🙌", "fan1", "m2");
  await setTopReactors(t, guildId, kudos, true);
  await runJobs(t);
  await react(t, guildId, "🙌", "fan2", "m3");
  await react(t, guildId, "🙌", "fan2", "m4");

  expect(counts(await board(t, guildId, "reactors", "day", "2026-12-09"))).toEqual(["fan1: 1", "fan2: 1"]);
  expect(counts(await board(t, guildId, "reactors", "day", "2026-12-14"))).toEqual(["fan2: 2", "fan1: 1"]);
  // Weeks start Monday.
  expect(counts(await board(t, guildId, "reactors", "week", "2026-12-13"))).toEqual(["fan1: 1", "fan2: 1"]);
  expect(counts(await board(t, guildId, "reactors", "week"))).toEqual(["fan2: 2", "fan1: 1"]);
  expect(counts(await board(t, guildId, "reactors", "month"))).toEqual(["fan2: 3", "fan1: 2"]);
  expect(counts(await board(t, guildId, "reactors", "year", "2025"))).toEqual([]);
});

test("people hidden from leaderboards are left off Top reactors too", async () => {
  const t = newBackend();
  const guildId = await addGuild(t);
  const kudos = await addKudos(t, guildId);
  await t.run((ctx) =>
    ctx.db.insert("users", {
      discordId: "shy",
      username: "shy",
      name: "Shy",
      avatarUrl: "",
      hideFromLeaderboards: true,
    }),
  );
  await setTopReactors(t, guildId, kudos, true);
  await runJobs(t);
  await react(t, guildId, "🙌", "shy", "m1");
  await react(t, guildId, "🙌", "shy", "m2");
  await react(t, guildId, "🙌", "fan", "m1");

  const b = await board(t, guildId, "reactors");
  expect(counts(b)).toEqual(["fan: 1"]);
  expect(b.entries[0].rank).toBe(1);
});

test("reactions while it's catching up are counted once", async () => {
  const t = newBackend();
  const guildId = await addGuild(t);
  const kudos = await addKudos(t, guildId);
  await react(t, guildId, "🙌", "fan1", "m1");
  await react(t, guildId, "🙌", "fan2", "m1");

  // Turned on, but the job hasn't run: a reaction now, and an old one taken back.
  await setTopReactors(t, guildId, kudos, true);
  await react(t, guildId, "🙌", "fan1", "m2");
  await unreact(t, guildId, "🙌", "fan2", "m1");
  // Clearing done, catching up not yet: these count live.
  await t.mutation(internal.topReactors.fill, {
    trackerId: kudos,
    run: (await t.run((ctx) => ctx.db.get(kudos)))!.topReactors!.run,
    phase: "clear",
  });
  await react(t, guildId, "🙌", "fan1", "m3");
  await react(t, guildId, "🙌", "fan2", "m3");
  await unreact(t, guildId, "🙌", "fan2", "m3");
  await runJobs(t);

  expect(counts(await board(t, guildId, "reactors"))).toEqual(["fan1: 3"]);
});

test("turning it off deletes the rows; turning it back on counts again", async () => {
  const t = newBackend();
  const guildId = await addGuild(t);
  const kudos = await addKudos(t, guildId);
  await react(t, guildId, "🙌", "fan", "m1");
  await setTopReactors(t, guildId, kudos, true);
  await runJobs(t);
  expect(await reactorRows(t, kudos)).not.toEqual([]);

  await setTopReactors(t, guildId, kudos, false);
  await runJobs(t);
  expect(await reactorRows(t, kudos)).toEqual([]);
  // While it's off, reactions only count toward who got them.
  await react(t, guildId, "🙌", "fan", "m2");
  expect(await reactorRows(t, kudos)).toEqual([]);

  await setTopReactors(t, guildId, kudos, true);
  await runJobs(t);
  expect(counts(await board(t, guildId, "reactors"))).toEqual(["fan: 2"]);
});

test("phrase trackers can't show top reactors", async () => {
  const t = newBackend();
  const guildId = await addGuild(t);
  const phrase = await t.run((ctx) =>
    ctx.db.insert("trackers", {
      guildId,
      key: "wtf",
      name: "WTF",
      kind: "phrase",
      phrase: "ayo wtf",
      emoji: "💬",
      emojiDisplay: "💬",
      access: "everyone",
      roleIds: [],
      allowSelf: true,
      enabled: true,
      createdAt: 0,
    }),
  );
  const result = await setTopReactors(t, guildId, phrase, true);
  expect(result.showTopReactors).toBe(false);
});

test("recounting after a timezone change counts Top reactors again", async () => {
  const t = newBackend();
  const guildId = await addGuild(t);
  const kudos = await addKudos(t, guildId);
  await setTopReactors(t, guildId, kudos, true);
  await runJobs(t);
  await react(t, guildId, "🙌", "fan", "m1");
  await react(t, guildId, "👏", "fan", "m2");

  await t.mutation(internal.trackers.rebuildTracker, { trackerId: kudos, phase: "clear" });
  await runJobs(t);

  const b = await board(t, guildId, "reactors");
  expect(b.catchingUp).toBe(false);
  expect(counts(b)).toEqual(["fan: 2"]);
});

test("past messages counted while it's on count toward Top reactors", async () => {
  const t = newBackend();
  const guildId = await addGuild(t);
  const kudos = await addKudos(t, guildId);
  await setTopReactors(t, guildId, kudos, true);
  await runJobs(t);
  await react(t, guildId, "🙌", "fan1", "m1");

  const backfillId = await t.run((ctx) =>
    ctx.db.insert("backfills", {
      guildId,
      trackerId: kudos,
      status: "running",
      channelIndex: 0,
      scanned: 0,
      counted: 0,
      skipped: [],
      startedAt: Date.now(),
      updatedAt: Date.now(),
    }),
  );
  const old = Date.parse("2026-11-02T18:00:00Z");
  await t.mutation(internal.backfill.record, {
    backfillId,
    timezone: "America/Chicago",
    weekStart: "monday",
    profiles: [],
    events: [
      // Already counted live: only the new emoji is added.
      { messageId: "m1", channelId: "c1", reactorId: "fan1", targetId: "author", at: old, emojis: ["👏"] },
      { messageId: "old1", channelId: "c1", reactorId: "fan1", targetId: "author", at: old, emojis: ["🙌"] },
      { messageId: "old1", channelId: "c1", reactorId: "fan2", targetId: "author", at: old, emojis: ["👏"] },
    ],
  });

  const b = await board(t, guildId, "reactors");
  expect(counts(b)).toEqual(["fan1: 2", "fan2: 1"]);
  expect(sorted(b.entries[0].emojis)).toEqual([
    { emoji: "👏", count: 1 },
    { emoji: "🙌", count: 2 },
  ]);
  expect(counts(await board(t, guildId, "reactors", "month", "2026-11"))).toEqual(["fan1: 1", "fan2: 1"]);
});
