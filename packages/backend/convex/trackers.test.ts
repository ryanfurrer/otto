/**
 * Counting reactions into leaderboards, and each row's per-emoji breakdown.
 * One person counts once per message, however many of a tracker's emoji they
 * use; the breakdown counts each emoji they used.
 */
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { api, internal } from "./_generated/api";
import type { Id } from "./_generated/dataModel";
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

test("the bot's leaderboard gets board totals only when it asks", async () => {
  const t = newBackend();
  const guildId = await addGuild(t);
  await addKudos(t, guildId);
  await reactTo(t, guildId, "🙌", "fan1", "author1", "m1");
  await reactTo(t, guildId, "👏", "fan2", "author2", "m2");
  await reactTo(t, guildId, "👏", "fan3", "author3", "m3");
  const get = (emojiTotals?: boolean, limit?: number) =>
    t.query(api.leaderboards.get, { botSecret: SECRET, guildId, tracker: "kudos", period: "week", emojiTotals, limit });

  expect((await get()).emojiTotals).toBeNull();
  // Totals cover everyone, not just the people shown.
  const board = await get(true, 1);
  expect(board.entries).toHaveLength(1);
  expect(sorted(board.emojiTotals ?? undefined)).toEqual([
    { emoji: "👏", count: 2 },
    { emoji: "🙌", count: 1 },
  ]);
});
