/**
 * Counting reactions into leaderboards, and each row's per-emoji breakdown.
 * One person counts once per message, however many of a tracker's emoji they
 * use; the breakdown counts each emoji they used.
 */
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { api, internal } from "./_generated/api";
import type { Id } from "./_generated/dataModel";
import type { Period } from "./lib/periods";
import { addGuild, newBackend, signIn } from "./test.setup";

const SECRET = "test-bot-secret";
beforeEach(() => vi.stubEnv("BOT_SECRET", SECRET));
afterEach(() => {
  vi.unstubAllEnvs();
  vi.useRealTimers();
});

type Backend = ReturnType<typeof newBackend>;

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

const react = (t: Backend, guildId: string, emoji: string, reactorId: string, messageId = "m1") =>
  t.mutation(api.trackers.recordReaction, {
    secret: SECRET,
    guildId,
    emoji,
    messageId,
    channelId: "c1",
    reactor: { userId: reactorId, isAdmin: false, roleIds: [] },
    targetId: "author",
    profiles: [],
  });

const unreact = (t: Backend, guildId: string, emoji: string, reactorId: string, messageId = "m1") =>
  t.mutation(api.trackers.removeReaction, { secret: SECRET, guildId, emoji, messageId, reactorId });

/** The author's all-time row. */
const allTime = (t: Backend, trackerId: Id<"trackers">) =>
  t.run((ctx) =>
    ctx.db
      .query("trackerTotals")
      .withIndex("by_board_user", (q) =>
        q.eq("trackerId", trackerId).eq("period", "all").eq("bucket", "all").eq("userId", "author"),
      )
      .unique(),
  );

const sorted = (emojis: { emoji: string; count: number }[] | undefined) =>
  [...(emojis ?? [])].sort((a, b) => a.emoji.localeCompare(b.emoji));

test("a reaction counts once and shows which emoji", async () => {
  const t = newBackend();
  const guildId = await addGuild(t);
  const kudos = await addKudos(t, guildId);
  await react(t, guildId, "🙌", "fan");
  const row = await allTime(t, kudos);
  expect(row?.count).toBe(1);
  expect(row?.emojis).toEqual([{ emoji: "🙌", count: 1 }]);
});

test("both emoji from one person count once, and once each in the breakdown", async () => {
  const t = newBackend();
  const guildId = await addGuild(t);
  const kudos = await addKudos(t, guildId);
  await react(t, guildId, "🙌", "fan");
  await react(t, guildId, "👏", "fan");
  const row = await allTime(t, kudos);
  expect(row?.count).toBe(1);
  expect(sorted(row?.emojis)).toEqual([
    { emoji: "👏", count: 1 },
    { emoji: "🙌", count: 1 },
  ]);
});

test("taking one emoji off keeps the count and updates the breakdown", async () => {
  const t = newBackend();
  const guildId = await addGuild(t);
  const kudos = await addKudos(t, guildId);
  await react(t, guildId, "🙌", "fan");
  await react(t, guildId, "👏", "fan");
  await unreact(t, guildId, "🙌", "fan");
  const row = await allTime(t, kudos);
  expect(row?.count).toBe(1);
  expect(row?.emojis).toEqual([{ emoji: "👏", count: 1 }]);

  await unreact(t, guildId, "👏", "fan");
  expect(await allTime(t, kudos)).toBeNull();
});

test("different people with different emoji", async () => {
  const t = newBackend();
  const guildId = await addGuild(t);
  const kudos = await addKudos(t, guildId);
  await react(t, guildId, "🙌", "fan1");
  await react(t, guildId, "🙌", "fan2");
  await react(t, guildId, "👏", "fan3");
  const row = await allTime(t, kudos);
  expect(row?.count).toBe(3);
  expect(sorted(row?.emojis)).toEqual([
    { emoji: "👏", count: 1 },
    { emoji: "🙌", count: 2 },
  ]);
});

test("the leaderboard lists the tracker's emoji and each row's breakdown", async () => {
  const t = newBackend();
  const guildId = await addGuild(t);
  await addKudos(t, guildId);
  await react(t, guildId, "🙌", "fan1");
  await react(t, guildId, "👏", "fan2");
  const board = await t.query(api.leaderboards.get, {
    botSecret: SECRET,
    guildId,
    tracker: "kudos",
    period: "all",
  });
  expect(board.tracker.emojis.map((e) => e.emoji)).toEqual(["🙌", "👏"]);
  expect(board.entries[0].count).toBe(2);
  expect(sorted(board.entries[0].emojis)).toEqual([
    { emoji: "👏", count: 1 },
    { emoji: "🙌", count: 1 },
  ]);
});

/** A row and event as they were before breakdowns: no `emojis` on either. */
async function addOldCount(t: Backend, guildId: string, trackerId: Id<"trackers">) {
  await t.run(async (ctx) => {
    const buckets = [{ period: "all" as const, bucket: "all" }];
    await ctx.db.insert("trackerEvents", {
      guildId,
      trackerId,
      messageId: "old",
      channelId: "c1",
      reactorId: "oldfan",
      targetId: "author",
      at: 1,
      buckets,
    });
    await ctx.db.insert("trackerTotals", {
      guildId,
      trackerId,
      period: "all",
      bucket: "all",
      userId: "author",
      count: 1,
    });
  });
}

test("rows from before breakdowns don't show a partial one", async () => {
  const t = newBackend();
  const guildId = await addGuild(t);
  const kudos = await addKudos(t, guildId);
  await addOldCount(t, guildId, kudos);
  await react(t, guildId, "👏", "fan");
  const row = await allTime(t, kudos);
  expect(row?.count).toBe(2);
  expect(row?.emojis).toBeUndefined();
});

test("fillEmojiBreakdowns fills old rows without changing counts", async () => {
  vi.useFakeTimers();
  const t = newBackend();
  const guildId = await addGuild(t);
  const kudos = await addKudos(t, guildId);
  await addOldCount(t, guildId, kudos);
  await react(t, guildId, "👏", "fan");
  // The job counts events from before it started.
  vi.advanceTimersByTime(1000);

  await t.mutation(internal.trackers.fillEmojiBreakdowns, {});
  await t.finishAllScheduledFunctions(vi.runAllTimers);

  const row = await allTime(t, kudos);
  expect(row?.count).toBe(2);
  // The old event meant the first emoji.
  expect(sorted(row?.emojis)).toEqual([
    { emoji: "👏", count: 1 },
    { emoji: "🙌", count: 1 },
  ]);

  // Running it again gives the same answer.
  await t.mutation(internal.trackers.fillEmojiBreakdowns, {});
  await t.finishAllScheduledFunctions(vi.runAllTimers);
  expect(sorted((await allTime(t, kudos))?.emojis)).toEqual(sorted(row?.emojis));
});

test("recounting a tracker keeps the breakdown", async () => {
  vi.useFakeTimers();
  const t = newBackend();
  const guildId = await addGuild(t);
  const kudos = await addKudos(t, guildId);
  await react(t, guildId, "🙌", "fan1");
  await react(t, guildId, "👏", "fan1");
  await react(t, guildId, "👏", "fan2");

  await t.mutation(internal.trackers.rebuildTracker, { trackerId: kudos, phase: "clear" });
  await t.finishAllScheduledFunctions(vi.runAllTimers);

  const row = await allTime(t, kudos);
  expect(row?.count).toBe(2);
  expect(sorted(row?.emojis)).toEqual([
    { emoji: "👏", count: 2 },
    { emoji: "🙌", count: 1 },
  ]);
});

// ------------------------------------------------------- board-wide totals

/** A manager signed in to the dashboard. */
async function asManager(t: Backend, guildId: string) {
  const { as, discordId } = await signIn(t);
  await t.run((ctx) =>
    ctx.db.insert("permissionCache", {
      guildId,
      discordId,
      isMember: true,
      canManage: true,
      isAdmin: false,
      checkedAt: Date.now(),
    }),
  );
  return as;
}

/** Two authors, so totals have to add up more than one row. */
const reactTo = (t: Backend, guildId: string, emoji: string, reactorId: string, targetId: string, messageId: string) =>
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

test("the tracker page adds up each emoji across everyone", async () => {
  const t = newBackend();
  const guildId = await addGuild(t);
  const kudos = await addKudos(t, guildId);
  await reactTo(t, guildId, "🙌", "fan1", "author1", "m1");
  await reactTo(t, guildId, "👏", "fan1", "author1", "m1");
  await reactTo(t, guildId, "🙌", "fan2", "author2", "m2");
  await reactTo(t, guildId, "🙌", "fan3", "author2", "m3");

  const as = await asManager(t, guildId);
  const summary = await as.query(api.trackers.summary, { guildId, trackerId: kudos });
  expect(summary.total).toBe(3);
  expect(summary.people).toBe(2);
  // fan1 used both on one message: once in the total, once each here.
  expect(sorted(summary.emojis ?? undefined)).toEqual([
    { emoji: "👏", count: 1 },
    { emoji: "🙌", count: 3 },
  ]);
});

test("hidden people still count toward the totals", async () => {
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
  await reactTo(t, guildId, "👏", "fan1", "shy", "m1");
  await reactTo(t, guildId, "🙌", "fan1", "author", "m2");

  const as = await asManager(t, guildId);
  const summary = await as.query(api.trackers.summary, { guildId, trackerId: kudos });
  expect(sorted(summary.emojis ?? undefined)).toEqual([
    { emoji: "👏", count: 1 },
    { emoji: "🙌", count: 1 },
  ]);
});

test("no totals while older rows have no breakdown", async () => {
  const t = newBackend();
  const guildId = await addGuild(t);
  const kudos = await addKudos(t, guildId);
  await addOldCount(t, guildId, kudos);
  await reactTo(t, guildId, "👏", "fan", "author2", "m1");

  const as = await asManager(t, guildId);
  const summary = await as.query(api.trackers.summary, { guildId, trackerId: kudos });
  expect(summary.total).toBe(2);
  expect(summary.emojis).toBeNull();
});

test("phrase trackers have no emoji totals", async () => {
  const t = newBackend();
  const guildId = await addGuild(t);
  const ayo = await t.run((ctx) =>
    ctx.db.insert("trackers", {
      guildId,
      key: "ayo",
      name: "Ayo",
      kind: "phrase",
      phrase: "ayo",
      emoji: "😳",
      emojiDisplay: "😳",
      access: "everyone",
      roleIds: [],
      allowSelf: true,
      enabled: true,
      createdAt: 0,
    }),
  );
  const as = await asManager(t, guildId);
  const summary = await as.query(api.trackers.summary, { guildId, trackerId: ayo });
  expect(summary).toEqual({ total: 0, people: 0, emojis: null });
});

// ------------------------------------------------- kept board emoji totals

/** One board's kept emoji totals row. */
const boardRow = (t: Backend, trackerId: Id<"trackers">, period: Period, bucket: string) =>
  t.run((ctx) =>
    ctx.db
      .query("trackerEmojiTotals")
      .withIndex("by_board", (q) => q.eq("trackerId", trackerId).eq("period", period).eq("bucket", bucket))
      .unique(),
  );

/**
 * Every board with rows has a complete totals row, and each one is exactly
 * the sum of its people's breakdowns.
 */
async function expectTotalsMatchRows(t: Backend, trackerId: Id<"trackers">) {
  const { rows, boards } = await t.run(async (ctx) => ({
    rows: await ctx.db
      .query("trackerTotals")
      .withIndex("by_tracker", (q) => q.eq("trackerId", trackerId))
      .collect(),
    boards: await ctx.db
      .query("trackerEmojiTotals")
      .withIndex("by_board", (q) => q.eq("trackerId", trackerId))
      .collect(),
  }));
  const sums = new Map<string, Map<string, number>>();
  for (const row of rows) {
    const key = `${row.period}|${row.bucket}`;
    const sum = sums.get(key) ?? new Map<string, number>();
    for (const e of row.emojis ?? []) sum.set(e.emoji, (sum.get(e.emoji) ?? 0) + e.count);
    sums.set(key, sum);
  }
  for (const key of sums.keys()) {
    expect(boards.some((b) => `${b.period}|${b.bucket}` === key), `totals row for ${key}`).toBe(true);
  }
  for (const board of boards) {
    const sum = sums.get(`${board.period}|${board.bucket}`) ?? new Map<string, number>();
    const expected = [...sum].filter(([, n]) => n > 0).map(([emoji, count]) => ({ emoji, count }));
    expect(board.complete).toBe(true);
    expect(sorted(board.emojis.filter((e) => e.count > 0))).toEqual(sorted(expected));
  }
}

const board = (t: Backend, guildId: string, period: Period, opts: { date?: string; limit?: number } = {}) =>
  t.query(api.leaderboards.get, { botSecret: SECRET, guildId, tracker: "kudos", period, ...opts });

test("leaderboards show board totals across everyone, not just the people listed", async () => {
  const t = newBackend();
  const guildId = await addGuild(t);
  const kudos = await addKudos(t, guildId);
  await reactTo(t, guildId, "🙌", "fan1", "author1", "m1");
  await reactTo(t, guildId, "👏", "fan2", "author2", "m2");
  await reactTo(t, guildId, "👏", "fan3", "author3", "m3");

  for (const period of ["week", "month", "all"] as const) {
    const shown = await board(t, guildId, period, { limit: 1 });
    expect(shown.entries).toHaveLength(1);
    expect(sorted(shown.emojiTotals ?? undefined)).toEqual([
      { emoji: "👏", count: 2 },
      { emoji: "🙌", count: 1 },
    ]);
  }
  await expectTotalsMatchRows(t, kudos);
});

test("totals follow counting, a second emoji, and uncounting", async () => {
  const t = newBackend();
  const guildId = await addGuild(t);
  const kudos = await addKudos(t, guildId);
  await reactTo(t, guildId, "🙌", "fan1", "author1", "m1");
  await reactTo(t, guildId, "👏", "fan1", "author1", "m1");
  await reactTo(t, guildId, "🙌", "fan2", "author2", "m2");
  expect(sorted((await boardRow(t, kudos, "all", "all"))?.emojis)).toEqual([
    { emoji: "👏", count: 1 },
    { emoji: "🙌", count: 2 },
  ]);
  await expectTotalsMatchRows(t, kudos);

  // Taking one emoji off keeps the reaction counted but changes the totals.
  await unreact(t, guildId, "🙌", "fan1", "m1");
  expect(sorted((await boardRow(t, kudos, "all", "all"))?.emojis)).toEqual([
    { emoji: "👏", count: 1 },
    { emoji: "🙌", count: 1 },
  ]);
  // Taking the last one off uncounts it, and its row goes.
  await unreact(t, guildId, "👏", "fan1", "m1");
  await unreact(t, guildId, "🙌", "fan2", "m2");
  expect((await boardRow(t, kudos, "all", "all"))?.emojis).toEqual([]);
  expect((await board(t, guildId, "all")).emojiTotals).toEqual([]);
  await expectTotalsMatchRows(t, kudos);
});

test("each period's totals start fresh with the new week and month", async () => {
  vi.useFakeTimers();
  // Monday, November 30, at noon in Chicago.
  vi.setSystemTime(new Date("2026-11-30T18:00:00Z"));
  const t = newBackend();
  const guildId = await addGuild(t);
  const kudos = await addKudos(t, guildId);
  await reactTo(t, guildId, "🙌", "fan1", "author1", "m1");
  // The next Tuesday: a new week and a new month.
  vi.setSystemTime(new Date("2026-12-08T18:00:00Z"));
  await reactTo(t, guildId, "👏", "fan2", "author2", "m2");
  await reactTo(t, guildId, "👏", "fan3", "author2", "m3");

  const now = [{ emoji: "👏", count: 2 }];
  const before = [{ emoji: "🙌", count: 1 }];
  expect((await board(t, guildId, "week")).emojiTotals).toEqual(now);
  expect((await board(t, guildId, "month")).emojiTotals).toEqual(now);
  expect((await board(t, guildId, "week", { date: "2026-11-30" })).emojiTotals).toEqual(before);
  expect((await board(t, guildId, "month", { date: "2026-11-30" })).emojiTotals).toEqual(before);
  expect(sorted((await board(t, guildId, "all")).emojiTotals ?? undefined)).toEqual([...now, ...before]);
  await expectTotalsMatchRows(t, kudos);
});

test("a tracker page and a leaderboard read the same totals", async () => {
  const t = newBackend();
  const guildId = await addGuild(t);
  const kudos = await addKudos(t, guildId);
  await reactTo(t, guildId, "🙌", "fan1", "author1", "m1");
  await reactTo(t, guildId, "👏", "fan2", "author2", "m2");
  const as = await asManager(t, guildId);
  const summary = await as.query(api.trackers.summary, { guildId, trackerId: kudos });
  expect(summary.emojis).toEqual((await board(t, guildId, "all")).emojiTotals);
});

/** All of the tracker's kept emoji totals rows. */
const boardRows = (t: Backend, trackerId: Id<"trackers">) =>
  t.run((ctx) =>
    ctx.db
      .query("trackerEmojiTotals")
      .withIndex("by_board", (q) => q.eq("trackerId", trackerId))
      .collect(),
  );

type Manager = Awaited<ReturnType<typeof asManager>>;
const setEmojis = (as: Manager, guildId: string, trackerId: Id<"trackers">, emojis: string[]) =>
  as.mutation(api.trackers.update, { guildId, trackerId, emojis });

test("single-emoji trackers keep no board totals and don't show them", async () => {
  const t = newBackend();
  const guildId = await addGuild(t);
  const kudos = await addKudos(t, guildId);
  await t.run((ctx) => ctx.db.patch(kudos, { extraEmojis: undefined }));
  await reactTo(t, guildId, "🙌", "fan1", "author1", "m1");
  await reactTo(t, guildId, "🙌", "fan2", "author2", "m2");
  await unreact(t, guildId, "🙌", "fan2", "m2");
  expect(await boardRows(t, kudos)).toEqual([]);
  // People's rows still get their breakdown, ready for a second emoji.
  const rows = await t.run((ctx) => ctx.db.query("trackerTotals").collect());
  expect(rows.every((r) => r.emojis !== undefined)).toBe(true);

  expect((await board(t, guildId, "all")).emojiTotals).toBeNull();
  const as = await asManager(t, guildId);
  const summary = await as.query(api.trackers.summary, { guildId, trackerId: kudos });
  expect(summary).toEqual({ total: 1, people: 1, emojis: null });
});

test("backfills, recounts and fills keep no totals for single-emoji trackers", async () => {
  vi.useFakeTimers();
  const t = newBackend();
  const guildId = await addGuild(t);
  const kudos = await addKudos(t, guildId);
  await t.run((ctx) => ctx.db.patch(kudos, { extraEmojis: undefined }));
  await reactTo(t, guildId, "🙌", "fan1", "author1", "m1");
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
  await t.mutation(internal.backfill.record, {
    backfillId,
    events: [
      { messageId: "m2", channelId: "c1", reactorId: "fan2", targetId: "author2", at: Date.now(), emojis: ["🙌"] },
    ],
    profiles: [],
    timezone: "America/Chicago",
    weekStart: "monday",
  });
  await t.mutation(internal.trackers.rebuildTracker, { trackerId: kudos, phase: "clear" });
  await t.finishAllScheduledFunctions(vi.runAllTimers);
  await t.mutation(internal.trackers.fillEmojiBreakdowns, {});
  await t.finishAllScheduledFunctions(vi.runAllTimers);
  expect(await t.mutation(internal.trackers.fillEmojiTotals, {})).toEqual({ started: 0 });
  await t.finishAllScheduledFunctions(vi.runAllTimers);
  // A big board's first write doesn't add it up in the background either.
  await addRows(t, guildId, kudos, "all", "all", 60, [{ emoji: "🙌", count: 1 }]);
  await reactTo(t, guildId, "🙌", "fan3", "author3", "m3");
  await t.finishAllScheduledFunctions(vi.runAllTimers);
  expect(await boardRows(t, kudos)).toEqual([]);
});

test("a second emoji starts totals from then on, and past periods show none", async () => {
  vi.useFakeTimers();
  // Monday, November 30, at noon in Chicago.
  vi.setSystemTime(new Date("2026-11-30T18:00:00Z"));
  const t = newBackend();
  const guildId = await addGuild(t);
  const kudos = await addKudos(t, guildId);
  await t.run((ctx) => ctx.db.patch(kudos, { extraEmojis: undefined }));
  await reactTo(t, guildId, "🙌", "fan1", "author1", "m1");
  // The next week, and the next month.
  vi.setSystemTime(new Date("2026-12-08T18:00:00Z"));
  await reactTo(t, guildId, "🙌", "fan2", "author2", "m2");
  expect(await boardRows(t, kudos)).toEqual([]);

  const as = await asManager(t, guildId);
  await setEmojis(as, guildId, kudos, ["🙌", "👏"]);
  await t.finishAllScheduledFunctions(vi.runAllTimers);
  // Nothing adds up the old boards.
  expect(await boardRows(t, kudos)).toEqual([]);
  // Until something is counted, no board has totals to show.
  expect((await board(t, guildId, "all")).emojiTotals).toBeNull();
  expect((await as.query(api.trackers.summary, { guildId, trackerId: kudos })).emojis).toBeNull();

  // The next count adds up each board it touches from its rows.
  await reactTo(t, guildId, "👏", "fan3", "author2", "m3");
  await t.finishAllScheduledFunctions(vi.runAllTimers);
  expect(sorted((await board(t, guildId, "all")).emojiTotals ?? undefined)).toEqual([
    { emoji: "👏", count: 1 },
    { emoji: "🙌", count: 2 },
  ]);
  expect(sorted((await board(t, guildId, "week")).emojiTotals ?? undefined)).toEqual([
    { emoji: "👏", count: 1 },
    { emoji: "🙌", count: 1 },
  ]);
  expect(sorted((await board(t, guildId, "month")).emojiTotals ?? undefined)).toEqual([
    { emoji: "👏", count: 1 },
    { emoji: "🙌", count: 1 },
  ]);
  expect((await as.query(api.trackers.summary, { guildId, trackerId: kudos })).emojis).toEqual(
    (await board(t, guildId, "all")).emojiTotals,
  );

  // Last week and last month keep their leaderboards, with no totals line.
  for (const period of ["week", "month"] as const) {
    const past = await board(t, guildId, period, { date: "2026-11-30" });
    expect(past.emojiTotals).toBeNull();
    expect(past.entries.map((e) => [e.userId, e.count])).toEqual([["author1", 1]]);
  }
  expect(await boardRow(t, kudos, "week", "2026-11-30")).toBeNull();
});

test("a big current board starts its totals in the background after a second emoji", async () => {
  vi.useFakeTimers();
  const t = newBackend();
  const guildId = await addGuild(t);
  const kudos = await addKudos(t, guildId);
  await t.run((ctx) => ctx.db.patch(kudos, { extraEmojis: undefined }));
  // More people than are added up on the spot.
  await addRows(t, guildId, kudos, "all", "all", 60, [{ emoji: "🙌", count: 2 }]);
  const as = await asManager(t, guildId);
  await setEmojis(as, guildId, kudos, ["🙌", "👏"]);
  await t.finishAllScheduledFunctions(vi.runAllTimers);
  expect(await boardRows(t, kudos)).toEqual([]);

  await reactTo(t, guildId, "👏", "fan", "author", "m1");
  expect(await boardRow(t, kudos, "all", "all")).toBeNull();
  await t.finishAllScheduledFunctions(vi.runAllTimers);
  expect(sorted((await board(t, guildId, "all")).emojiTotals ?? undefined)).toEqual([
    { emoji: "👏", count: 1 },
    { emoji: "🙌", count: 120 },
  ]);
  await expectTotalsMatchRows(t, kudos);
});

test("going back to one emoji drops the totals", async () => {
  vi.useFakeTimers();
  const t = newBackend();
  const guildId = await addGuild(t);
  const kudos = await addKudos(t, guildId);
  const as = await asManager(t, guildId);
  await reactTo(t, guildId, "🙌", "fan1", "author1", "m1");
  await reactTo(t, guildId, "👏", "fan2", "author2", "m2");
  expect((await boardRows(t, kudos)).length).toBeGreaterThan(0);

  await setEmojis(as, guildId, kudos, ["🙌"]);
  await t.finishAllScheduledFunctions(vi.runAllTimers);
  expect(await boardRows(t, kudos)).toEqual([]);
  await reactTo(t, guildId, "🙌", "fan3", "author1", "m3");
  expect(await boardRows(t, kudos)).toEqual([]);
  expect((await board(t, guildId, "all")).emojiTotals).toBeNull();
});

test("switching back and forth before the job runs still ends up right", async () => {
  vi.useFakeTimers();
  const t = newBackend();
  const guildId = await addGuild(t);
  const kudos = await addKudos(t, guildId);
  const as = await asManager(t, guildId);
  await reactTo(t, guildId, "🙌", "fan1", "author1", "m1");
  await reactTo(t, guildId, "👏", "fan2", "author2", "m2");
  await setEmojis(as, guildId, kudos, ["🙌"]);
  // Counted while the tracker had one emoji: its stale totals rows don't change.
  await reactTo(t, guildId, "🙌", "fan3", "author1", "m3");
  await reactTo(t, guildId, "🙌", "fan4", "author3", "m4");
  await setEmojis(as, guildId, kudos, ["🙌", "👏"]);
  // Counted before the clean-up runs: the row it makes is dropped too.
  await reactTo(t, guildId, "👏", "fan5", "author3", "m5");
  await t.finishAllScheduledFunctions(vi.runAllTimers);
  expect(await boardRows(t, kudos)).toEqual([]);
  expect((await board(t, guildId, "all")).emojiTotals).toBeNull();

  // The next count starts each board over from its rows.
  await reactTo(t, guildId, "👏", "fan6", "author1", "m6");
  expect(sorted((await board(t, guildId, "all")).emojiTotals ?? undefined)).toEqual([
    { emoji: "👏", count: 3 },
    { emoji: "🙌", count: 3 },
  ]);
  await expectTotalsMatchRows(t, kudos);
});

test("phrase trackers keep no board totals", async () => {
  const t = newBackend();
  const guildId = await addGuild(t);
  const ayo = await t.run((ctx) =>
    ctx.db.insert("trackers", {
      guildId,
      key: "ayo",
      name: "Ayo",
      kind: "phrase",
      phrase: "ayo",
      emoji: "😳",
      emojiDisplay: "😳",
      access: "everyone",
      roleIds: [],
      allowSelf: true,
      enabled: true,
      createdAt: 0,
    }),
  );
  await t.mutation(api.trackers.setPhraseMatches, {
    secret: SECRET,
    guildId,
    messageId: "m1",
    channelId: "c1",
    at: Date.now(),
    trackerIds: [ayo],
    author: { userId: "author", username: "author", displayName: "Author" },
  });
  expect(await t.run((ctx) => ctx.db.query("trackerEmojiTotals").collect())).toEqual([]);
});

test("a backfill adds to the totals once per board", async () => {
  const t = newBackend();
  const guildId = await addGuild(t);
  const kudos = await addKudos(t, guildId);
  // Counted live first, then found again by the backfill with a second emoji.
  await reactTo(t, guildId, "🙌", "fan1", "author1", "m1");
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
  const at = Date.now();
  const event = (messageId: string, reactorId: string, targetId: string, emojis: string[]) => ({
    messageId,
    channelId: "c1",
    reactorId,
    targetId,
    at,
    emojis,
  });
  const added = await t.mutation(internal.backfill.record, {
    backfillId,
    events: [
      event("m1", "fan1", "author1", ["🙌", "👏"]),
      event("m2", "fan2", "author1", ["👏"]),
      event("m3", "fan3", "author2", ["🙌", "👏"]),
    ],
    profiles: [],
    timezone: "America/Chicago",
    weekStart: "monday",
  });
  expect(added).toBe(2);
  expect(sorted((await board(t, guildId, "all")).emojiTotals ?? undefined)).toEqual([
    { emoji: "👏", count: 3 },
    { emoji: "🙌", count: 2 },
  ]);
  await expectTotalsMatchRows(t, kudos);
});

test("recounting a tracker adds its totals up again", async () => {
  vi.useFakeTimers();
  const t = newBackend();
  const guildId = await addGuild(t);
  const kudos = await addKudos(t, guildId);
  await reactTo(t, guildId, "🙌", "fan1", "author1", "m1");
  await reactTo(t, guildId, "👏", "fan1", "author1", "m1");
  await reactTo(t, guildId, "👏", "fan2", "author2", "m2");
  const totals = sorted((await board(t, guildId, "all")).emojiTotals ?? undefined);

  await t.mutation(internal.trackers.rebuildTracker, { trackerId: kudos, phase: "clear" });
  await t.finishAllScheduledFunctions(vi.runAllTimers);

  expect(sorted((await board(t, guildId, "all")).emojiTotals ?? undefined)).toEqual(totals);
  await expectTotalsMatchRows(t, kudos);
});

test("filling in old breakdowns makes the totals complete", async () => {
  vi.useFakeTimers();
  const t = newBackend();
  const guildId = await addGuild(t);
  const kudos = await addKudos(t, guildId);
  await addOldCount(t, guildId, kudos);
  await reactTo(t, guildId, "👏", "fan", "author2", "m1");
  expect((await board(t, guildId, "all")).emojiTotals).toBeNull();
  vi.advanceTimersByTime(1000);

  await t.mutation(internal.trackers.fillEmojiBreakdowns, {});
  await t.finishAllScheduledFunctions(vi.runAllTimers);

  expect(sorted((await board(t, guildId, "all")).emojiTotals ?? undefined)).toEqual([
    { emoji: "👏", count: 1 },
    { emoji: "🙌", count: 1 },
  ]);
  await expectTotalsMatchRows(t, kudos);
});

/** Leaderboard rows as they were before kept totals: breakdowns, but no totals rows. */
async function addRows(
  t: Backend,
  guildId: string,
  trackerId: Id<"trackers">,
  period: Period,
  bucket: string,
  people: number,
  emojis: { emoji: string; count: number }[],
) {
  await t.run(async (ctx) => {
    for (let i = 0; i < people; i++) {
      const count = Math.max(...emojis.map((e) => e.count));
      await ctx.db.insert("trackerTotals", { guildId, trackerId, period, bucket, userId: `p${i}`, count, emojis });
    }
  });
}

test("a big board without totals is added up in the background, then kept", async () => {
  vi.useFakeTimers();
  const t = newBackend();
  const guildId = await addGuild(t);
  const kudos = await addKudos(t, guildId);
  // More people than are added up on the spot.
  await addRows(t, guildId, kudos, "all", "all", 60, [{ emoji: "🙌", count: 2 }]);

  await reactTo(t, guildId, "👏", "fan", "author", "m1");
  expect(await boardRow(t, kudos, "all", "all")).toBeNull();
  await t.finishAllScheduledFunctions(vi.runAllTimers);
  expect(sorted((await boardRow(t, kudos, "all", "all"))?.emojis)).toEqual([
    { emoji: "👏", count: 1 },
    { emoji: "🙌", count: 120 },
  ]);

  // From then on, counting changes the row directly.
  await reactTo(t, guildId, "👏", "fan2", "author", "m2");
  expect(sorted((await board(t, guildId, "all")).emojiTotals ?? undefined)).toEqual([
    { emoji: "👏", count: 2 },
    { emoji: "🙌", count: 120 },
  ]);
  await expectTotalsMatchRows(t, kudos);
});

test("fillEmojiTotals adds up every board of every tracker", async () => {
  vi.useFakeTimers();
  const t = newBackend();
  const guildId = await addGuild(t);
  const kudos = await addKudos(t, guildId);
  await addRows(t, guildId, kudos, "all", "all", 3, [{ emoji: "🙌", count: 1 }]);
  await addRows(t, guildId, kudos, "week", "2026-11-30", 2, [
    { emoji: "🙌", count: 1 },
    { emoji: "👏", count: 1 },
  ]);
  await addRows(t, guildId, kudos, "week", "2026-12-07", 1, [{ emoji: "👏", count: 4 }]);
  await addRows(t, guildId, kudos, "month", "2026-12", 1, [{ emoji: "👏", count: 4 }]);
  // A second tracker still has a row from before breakdowns.
  const bans = await t.run((ctx) =>
    ctx.db.insert("trackers", {
      guildId,
      key: "bans",
      name: "Bans",
      kind: "reaction",
      emoji: "🔨",
      emojiDisplay: "🔨",
      extraEmojis: [{ emoji: "🚩", emojiDisplay: "🚩" }],
      access: "everyone",
      roleIds: [],
      allowSelf: false,
      enabled: true,
      createdAt: 0,
    }),
  );
  await addOldCount(t, guildId, bans);
  vi.advanceTimersByTime(1000);

  expect(await t.mutation(internal.trackers.fillEmojiTotals, {})).toEqual({ started: 2 });
  await t.finishAllScheduledFunctions(vi.runAllTimers);

  expect((await boardRow(t, kudos, "all", "all"))?.emojis).toEqual([{ emoji: "🙌", count: 3 }]);
  expect(sorted((await boardRow(t, kudos, "week", "2026-11-30"))?.emojis)).toEqual([
    { emoji: "👏", count: 2 },
    { emoji: "🙌", count: 2 },
  ]);
  expect((await boardRow(t, kudos, "week", "2026-12-07"))?.emojis).toEqual([{ emoji: "👏", count: 4 }]);
  expect((await boardRow(t, kudos, "month", "2026-12"))?.emojis).toEqual([{ emoji: "👏", count: 4 }]);
  await expectTotalsMatchRows(t, kudos);
  // The old row got its breakdown filled in first: the old event meant 🔨.
  expect((await boardRow(t, bans, "all", "all"))?.emojis).toEqual([{ emoji: "🔨", count: 1 }]);
  await expectTotalsMatchRows(t, bans);

  // Running it again gives the same answer.
  await t.mutation(internal.trackers.fillEmojiTotals, {});
  await t.finishAllScheduledFunctions(vi.runAllTimers);
  expect((await boardRow(t, kudos, "all", "all"))?.emojis).toEqual([{ emoji: "🙌", count: 3 }]);
  await expectTotalsMatchRows(t, kudos);
});

test("deleting a tracker deletes its totals", async () => {
  vi.useFakeTimers();
  const t = newBackend();
  const guildId = await addGuild(t);
  const kudos = await addKudos(t, guildId);
  await reactTo(t, guildId, "🙌", "fan1", "author1", "m1");
  await t.run((ctx) => ctx.db.delete(kudos));
  await t.mutation(internal.trackers.purge, { trackerId: kudos });
  await t.finishAllScheduledFunctions(vi.runAllTimers);
  expect(await t.run((ctx) => ctx.db.query("trackerEmojiTotals").collect())).toEqual([]);
});

// ------------------------------- with emoji use trackers and top reactors

/** 💀 Skull, an emoji use tracker counting 💀 and 😭, reactions included. */
async function addSkull(t: Backend, guildId: string) {
  return await t.run((ctx) =>
    ctx.db.insert("trackers", {
      guildId,
      key: "skull",
      name: "Skull",
      kind: "emojiUse",
      emoji: "💀",
      emojiDisplay: "💀",
      extraEmojis: [{ emoji: "😭", emojiDisplay: "😭" }],
      access: "everyone",
      roleIds: [],
      allowSelf: false,
      enabled: true,
      countReactions: true,
      createdAt: 0,
    }),
  );
}

/** The bot saw `by`'s message using these emoji (none: edited away, or deleted). */
const sawMessage = (t: Backend, guildId: string, messageId: string, emojis: string[], by: string | null) =>
  t.mutation(api.trackers.setPhraseMatches, {
    secret: SECRET,
    guildId,
    messageId,
    channelId: "c1",
    at: Date.now(),
    trackerIds: [],
    emojis,
    ...(by ? { author: { userId: by, username: by, displayName: by } } : {}),
  });

const runningBackfill = (t: Backend, guildId: string, trackerId: Id<"trackers">) =>
  t.run((ctx) =>
    ctx.db.insert("backfills", {
      guildId,
      trackerId,
      status: "running",
      channelIndex: 0,
      scanned: 0,
      counted: 0,
      skipped: [],
      startedAt: Date.now(),
      updatedAt: Date.now(),
    }),
  );

test("emoji use trackers keep board totals through messages, edits, reactions and past messages", async () => {
  const t = newBackend();
  const guildId = await addGuild(t);
  const skull = await addSkull(t, guildId);
  const skullBoard = () =>
    t.query(api.leaderboards.get, { botSecret: SECRET, guildId, tracker: "skull", period: "all" });

  await sawMessage(t, guildId, "m1", ["💀", "😭"], "sam");
  await sawMessage(t, guildId, "m2", ["💀"], "maya");
  expect(sorted((await skullBoard()).emojiTotals ?? undefined)).toEqual([
    { emoji: "💀", count: 2 },
    { emoji: "😭", count: 1 },
  ]);
  await expectTotalsMatchRows(t, skull);

  // Edited to use other ones of its emoji: still counted, totals follow.
  await sawMessage(t, guildId, "m2", ["😭"], "maya");
  await expectTotalsMatchRows(t, skull);
  // Reactions count for the reactor, and taking one back uncounts it.
  await reactTo(t, guildId, "💀", "lee", "sam", "m1");
  await reactTo(t, guildId, "😭", "lee", "sam", "m1");
  await expectTotalsMatchRows(t, skull);
  await reactTo(t, guildId, "😭", "kim", "sam", "m1");
  await unreact(t, guildId, "😭", "kim", "m1");
  await unreact(t, guildId, "💀", "lee", "m1");
  await expectTotalsMatchRows(t, skull);
  // Deleted: uncounted.
  await sawMessage(t, guildId, "m2", [], null);
  await expectTotalsMatchRows(t, skull);

  // Past messages: one already counted live (adds nothing), one new.
  await t.mutation(internal.backfill.record, {
    backfillId: await runningBackfill(t, guildId, skull),
    events: [
      { messageId: "m1", channelId: "c1", reactorId: "sam", targetId: "sam", at: Date.now(), emojis: ["💀"] },
      { messageId: "m0", channelId: "c1", reactorId: "sam", targetId: "sam", at: Date.now(), emojis: ["😭"] },
    ],
    profiles: [],
    timezone: "America/Chicago",
    weekStart: "monday",
  });
  expect(sorted((await skullBoard()).emojiTotals ?? undefined)).toEqual([
    { emoji: "💀", count: 1 },
    { emoji: "😭", count: 3 },
  ]);
  await expectTotalsMatchRows(t, skull);

  const as = await asManager(t, guildId);
  const summary = await as.query(api.trackers.summary, { guildId, trackerId: skull });
  expect(summary.emojis).toEqual((await skullBoard()).emojiTotals);
});

test("fillEmojiTotals covers emoji use trackers too", async () => {
  vi.useFakeTimers();
  const t = newBackend();
  const guildId = await addGuild(t);
  const skull = await addSkull(t, guildId);
  await addRows(t, guildId, skull, "all", "all", 2, [
    { emoji: "💀", count: 1 },
    { emoji: "😭", count: 2 },
  ]);
  expect(await t.mutation(internal.trackers.fillEmojiTotals, {})).toEqual({ started: 1 });
  await t.finishAllScheduledFunctions(vi.runAllTimers);
  expect(sorted((await boardRow(t, skull, "all", "all"))?.emojis)).toEqual([
    { emoji: "💀", count: 2 },
    { emoji: "😭", count: 4 },
  ]);
  await expectTotalsMatchRows(t, skull);
});

test("with top reactors on, totals still match who got them, on either view", async () => {
  vi.useFakeTimers();
  const t = newBackend();
  const guildId = await addGuild(t);
  const kudos = await addKudos(t, guildId);
  const manager = { secret: SECRET, userId: "boss", isAdmin: true, roleIds: [] };
  await t.mutation(api.trackers.update, { guildId, bot: manager, trackerId: kudos, showTopReactors: true });
  await t.finishAllScheduledFunctions(vi.runAllTimers);

  await reactTo(t, guildId, "🙌", "fan1", "author1", "m1");
  await reactTo(t, guildId, "👏", "fan1", "author1", "m1");
  await reactTo(t, guildId, "👏", "fan2", "author2", "m2");
  await reactTo(t, guildId, "🙌", "fan2", "author1", "m3");
  await unreact(t, guildId, "🙌", "fan2", "m3");
  await unreact(t, guildId, "🙌", "fan1", "m1");
  await expectTotalsMatchRows(t, kudos);

  // Past reactions, one already counted live.
  await t.mutation(internal.backfill.record, {
    backfillId: await runningBackfill(t, guildId, kudos),
    events: [
      { messageId: "m2", channelId: "c1", reactorId: "fan2", targetId: "author2", at: Date.now(), emojis: ["🙌"] },
      { messageId: "m4", channelId: "c1", reactorId: "fan3", targetId: "author2", at: Date.now(), emojis: ["🙌", "👏"] },
    ],
    profiles: [],
    timezone: "America/Chicago",
    weekStart: "monday",
  });
  await expectTotalsMatchRows(t, kudos);

  const view = (v: "top" | "reactors") =>
    t.query(api.leaderboards.get, { botSecret: SECRET, guildId, tracker: "kudos", period: "all", view: v });
  const top = await view("top");
  const reactors = await view("reactors");
  expect(reactors.view).toBe("reactors");
  expect(reactors.catchingUp).toBe(false);
  expect(reactors.entries.map((e) => e.userId).sort()).toEqual(["fan1", "fan2", "fan3"]);
  expect(sorted(top.emojiTotals ?? undefined)).toEqual([
    { emoji: "👏", count: 3 },
    { emoji: "🙌", count: 2 },
  ]);
  expect(reactors.emojiTotals).toEqual(top.emojiTotals);

  // A recount (timezone change) adds the totals up again, and Top reactors counts again.
  await t.mutation(internal.trackers.rebuildTracker, { trackerId: kudos, phase: "clear" });
  await t.finishAllScheduledFunctions(vi.runAllTimers);
  await expectTotalsMatchRows(t, kudos);
  expect(sorted((await view("reactors")).emojiTotals ?? undefined)).toEqual(sorted(top.emojiTotals ?? undefined));
});

test("a tracker named New doesn't take the address of the dashboard's New tracker page", async () => {
  const t = newBackend();
  const guildId = await addGuild(t);
  const { key } = await t.mutation(api.trackers.create, {
    guildId,
    bot: { secret: SECRET, userId: "42", isAdmin: true, roleIds: [] },
    name: "New",
    emoji: "🙌",
  });
  expect(key).toBe("new-2");
});
