/**
 * Erasing a server's data 30 days after Otto leaves it. Time is faked, and
 * scheduled functions are run to the end with `finishAllScheduledFunctions`.
 */
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { api, internal } from "./_generated/api";
import { GUILD_TABLES, PURGE_AFTER_LEAVING_DAYS } from "./guildData";
import schema from "./schema";
import { addGuild, newBackend } from "./test.setup";

type Backend = ReturnType<typeof newBackend>;

const SECRET = "test-bot-secret";
const DAY = 24 * 60 * 60 * 1000;
const START = Date.UTC(2026, 11, 18);

beforeEach(() => {
  vi.stubEnv("BOT_SECRET", SECRET);
  vi.useFakeTimers();
  vi.setSystemTime(START);
});
afterEach(() => {
  vi.unstubAllEnvs();
  vi.useRealTimers();
});

/** Move the clock forward, then run the daily job and everything it schedules. */
async function runDailyJob(t: Backend, daysLater: number) {
  vi.setSystemTime(START + daysLater * DAY);
  await t.mutation(internal.guildData.purgeLeft, {});
  await t.finishAllScheduledFunctions(vi.runAllTimers);
  // runAllTimers moves the clock to the last timer it ran: put it back.
  vi.setSystemTime(START + daysLater * DAY);
}

const guildRow = (t: Backend, guildId = "g1") =>
  t.run((ctx) =>
    ctx.db
      .query("guilds")
      .withIndex("by_guildId", (q) => q.eq("guildId", guildId))
      .unique(),
  );

/** The clock moves a millisecond or so as the test goes, so times are compared to the day. */
const nearDay = (time: number | undefined, day: number) => Math.abs((time ?? -1) - (START + day * DAY)) < 1000;

const leave = (t: Backend, guildId = "g1") => t.mutation(api.guilds.leaveFromBot, { secret: SECRET, guildId });
const rejoin = (t: Backend, guildId = "g1") =>
  t.mutation(api.guilds.syncFromBot, { secret: SECRET, guild: { guildId, name: "Test Server" } });

// ------------------------------------------------ what gets erased

/** A row in every table that has a guild id, for `guildId`. Returns the tracker. */
async function seedEverything(t: Backend, guildId: string) {
  return await t.run(async (ctx) => {
    const trackerId = await ctx.db.insert("trackers", {
      guildId,
      key: "kudos",
      name: "Kudos",
      emoji: "🙌",
      emojiDisplay: "🙌",
      access: "everyone",
      roleIds: [],
      allowSelf: false,
      enabled: true,
      createdAt: 0,
    });
    await ctx.db.insert("matchups", {
      guildId,
      key: "karma",
      name: "Karma",
      emoji: "🆚",
      emojiDisplay: "🆚",
      firstTrackerId: trackerId,
      secondTrackerId: trackerId,
      secondWeight: 1,
      enabled: true,
      createdAt: 0,
    });
    await ctx.db.insert("trackerEvents", {
      guildId,
      trackerId,
      messageId: "m1",
      channelId: "c1",
      reactorId: "u1",
      targetId: "u2",
      at: 0,
      buckets: [{ period: "all", bucket: "all" }],
    });
    await ctx.db.insert("trackerTotals", { guildId, trackerId, period: "all", bucket: "all", userId: "u2", count: 1 });
    await ctx.db.insert("trackerReactorTotals", {
      guildId,
      trackerId,
      period: "all",
      bucket: "all",
      userId: "u1",
      count: 1,
    });
    await ctx.db.insert("trackerEmojiTotals", {
      guildId,
      trackerId,
      period: "all",
      bucket: "all",
      emojis: [{ emoji: "🙌", count: 1 }],
      complete: true,
    });
    await ctx.db.insert("trackerSoundTotals", { guildId, trackerId, period: "all", bucket: "all", soundId: "1", count: 1 });
    await ctx.db.insert("trackerSoundPlayers", {
      guildId,
      trackerId,
      period: "all",
      bucket: "all",
      soundId: "1",
      userId: "u1",
      count: 1,
    });
    await ctx.db.insert("backfills", {
      guildId,
      trackerId,
      status: "done",
      channelIndex: 0,
      scanned: 0,
      counted: 0,
      skipped: [],
      startedAt: 0,
      updatedAt: 0,
    });
    const sourceId = await ctx.db.insert("streamSources", {
      platform: "twitch",
      externalId: `s-${guildId}`,
      login: "streamer",
      displayName: "Streamer",
      isLive: false,
      eventSubIds: [],
    });
    await ctx.db.insert("streamSubscriptions", { guildId, sourceId, channelId: "c1", addedBy: "42", createdAt: 0 });
    await ctx.db.insert("summarySchedules", {
      guildId,
      channelId: "c1",
      postChannelIds: [],
      frequency: "daily",
      hour: 9,
      minMessages: 5,
      enabled: true,
      createdAt: 0,
    });
    await ctx.db.insert("savedReplies", { guildId, name: "Hi", triggers: ["hi"], reply: "Hello", enabled: true, updatedAt: 0 });
    await ctx.db.insert("agentConversations", {
      guildId,
      userId: "u1",
      source: "dashboard",
      status: "closed",
      messages: [],
      questions: 0,
      createdAt: 0,
      updatedAt: 0,
    });
    await ctx.db.insert("auditLog", { guildId, actorId: "42", source: "dashboard", action: "x", at: 0 });
    await ctx.db.insert("emojiTotals", { guildId, period: "all", bucket: "all", emoji: "🙌", count: 1 });
    await ctx.db.insert("soundboardSounds", { guildId, soundId: "1", name: "airhorn" });
    await ctx.db.insert("ratedReplies", {
      messageId: `r-${guildId}`,
      guildId,
      channelId: "c1",
      feature: "ai answer",
      prompt: "p",
      model: "m",
      postedAt: 0,
      up: 1,
      down: 0,
    });
    await ctx.db.insert("replyVotes", { messageId: `r-${guildId}`, userId: "u1", vote: "up", at: 0 });
    await ctx.db.insert("keptAnswers", {
      guildId,
      messageId: `r-${guildId}`,
      prompt: "p",
      model: "m",
      question: "How do I?",
      answer: "Like this.",
      keptAt: 0,
    });
    await ctx.db.insert("aiAnswerUsage", { guildId, userId: "u1", at: 0 });
    await ctx.db.insert("summaryUsage", { guildId, userId: "u1", at: 0 });
    await ctx.db.insert("aiHelperUsage", { guildId, userId: "u1", at: 0 });
    await ctx.db.insert("permissionCache", { guildId, discordId: "u1", canManage: true, isAdmin: false, checkedAt: 0 });
    await ctx.db.insert("postFailures", {
      guildId,
      feature: "liveAlerts",
      channelId: "c1",
      reason: "missingAccess",
      firstSeen: 0,
      lastSeen: 0,
      count: 1,
    });
    await ctx.db.insert("noticeState", { guildId, key: "limit:trackers", kind: "limitReached", count: 1, firstAt: 0, alertedAt: 0 });
    await ctx.db.insert("notifications", {
      userId: "u1",
      kind: "limitReached",
      guildId,
      key: "limit:trackers",
      title: "A limit was reached",
      href: `/g/${guildId}`,
      count: 1,
      firstAt: 0,
      lastAt: 0,
    });
    const counts = await ctx.db.query("notificationCounts").withIndex("by_user", (q) => q.eq("userId", "u1")).unique();
    if (!counts) await ctx.db.insert("notificationCounts", { userId: "u1", unread: 2, total: 2 });
    await ctx.db.insert("reminders", {
      guildId,
      channelId: "c1",
      userId: "u1",
      what: "stand up",
      deliver: "dm",
      dueAt: START + 100 * DAY,
      createdAt: 0,
    });
    // What stays.
    await ctx.db.insert("savedMessages", {
      userId: "u1",
      guildId,
      channelId: "c1",
      messageId: "m1",
      authorId: "u2",
      authorName: "Author",
      content: "worth keeping",
      attachments: 0,
      postedAt: 0,
      savedAt: 0,
    });
    await ctx.db.insert("feedback", {
      userId: "u1",
      userName: "User",
      guildId,
      source: "discord",
      kind: "idea",
      note: "",
      state: "sent",
      createdAt: 0,
    } as never);
    await ctx.db.insert("limitOverrides", { key: "aiAnswersPerDay", guildId, value: 5, updatedBy: "owner", updatedAt: 0 });
    await ctx.db.insert("aiCalls", {
      at: 0,
      feature: "aiAnswer",
      model: "claude-haiku-5-5",
      guildId,
      inputTokens: 1,
      outputTokens: 1,
      cacheReadTokens: 0,
      cacheWriteTokens: 0,
      cost: 0.01,
    } as never);
    await ctx.db.insert("guildDeletions", {
      guildId,
      archiveKey: `archived:${guildId}:1`,
      requestedBy: "42",
      requestedAt: 0,
      purgeAt: START + 100 * DAY,
      status: "pending",
      settings: { timezone: "America/Chicago", weekStart: "monday", managerRoleIds: [] },
    });
    // Data a manager deleted earlier, still waiting under its archive key.
    await ctx.db.insert("auditLog", { guildId: `archived:${guildId}:1`, actorId: "42", source: "dashboard", action: "old", at: 0 });
    return trackerId;
  });
}

const rowsFor = (t: Backend, table: string, guildId: string) =>
  t.run(async (ctx) => {
    const rows = (await ctx.db.query(table as never).collect()) as { guildId?: string }[];
    return rows.filter((r) => r.guildId === guildId || r.guildId?.startsWith(`archived:${guildId}:`));
  });

test("every table with a guild id says whether a server's data is erased", () => {
  const withGuildId = Object.entries(schema.tables)
    .filter(([, table]) => "guildId" in (table as unknown as { validator: { fields: object } }).validator.fields)
    .map(([name]) => name)
    .sort();
  expect(withGuildId.length).toBeGreaterThan(10);
  // A new table with a guild id has to be added to GUILD_TABLES (and erased in eraseKey if it's the server's).
  expect(Object.keys(GUILD_TABLES).sort()).toEqual(withGuildId);
});

test("erasing a server takes every table marked erased and leaves the rest", async () => {
  const t = newBackend();
  await addGuild(t, "g1");
  await addGuild(t, "g2");
  await seedEverything(t, "g1");
  await seedEverything(t, "g2");
  await leave(t, "g1");

  await runDailyJob(t, PURGE_AFTER_LEAVING_DAYS + 1);

  for (const [table, rule] of Object.entries(GUILD_TABLES)) {
    const gone = await rowsFor(t, table, "g1");
    if (rule === "erased") expect(gone, `${table} should be erased`).toEqual([]);
    else expect(gone.length, `${table} should be kept (${rule.kept})`).toBeGreaterThan(0);
    // The other server is never touched.
    if (table !== "guilds") expect((await rowsFor(t, table, "g2")).length, `${table} for g2`).toBeGreaterThan(0);
  }
  expect(await t.run((ctx) => ctx.db.query("replyVotes").collect())).toHaveLength(1);
  expect(await guildRow(t, "g1")).toBeNull();
  expect(await guildRow(t, "g2")).not.toBeNull();
  // The bell's count follows: the one notification left is g2's.
  const counts = await t.run((ctx) => ctx.db.query("notificationCounts").collect());
  expect(counts).toHaveLength(1);
  expect(counts[0]).toMatchObject({ unread: 1, total: 1 });
});

test("people and staff are not erased with a server", async () => {
  const t = newBackend();
  await addGuild(t);
  await t.run(async (ctx) => {
    await ctx.db.insert("users", { discordId: "7", username: "u", name: "U", avatarUrl: "", favoriteGuildIds: ["g2"] });
    await ctx.db.insert("reminderPrefs", { userId: "7", deliver: "dm" });
    await ctx.db.insert("savedCounts", { userId: "7", count: 1 });
    await ctx.db.insert("discordUsers", { userId: "7", username: "u", displayName: "U", updatedAt: 0 });
    await ctx.db.insert("staff", { email: "a@example.com", passwordSet: false, addedBy: "owner", addedAt: 0 });
  });
  await leave(t);
  await runDailyJob(t, PURGE_AFTER_LEAVING_DAYS + 1);
  expect(await guildRow(t)).toBeNull();
  for (const table of ["users", "reminderPrefs", "savedCounts", "discordUsers", "staff"] as const) {
    expect(await t.run((ctx) => ctx.db.query(table).collect()), table).toHaveLength(1);
  }
});

// ---------------------------------------------------- the 30 days

test("left 29 days ago is kept, left 31 days ago is erased", async () => {
  const t = newBackend();
  await addGuild(t);
  await seedEverything(t, "g1");
  await leave(t);
  expect(nearDay((await guildRow(t))?.leftAt, 0)).toBe(true);

  await runDailyJob(t, 29);
  expect(await guildRow(t)).not.toBeNull();
  expect(await rowsFor(t, "trackers", "g1")).toHaveLength(1);

  await runDailyJob(t, 31);
  expect(await guildRow(t)).toBeNull();
  expect(await rowsFor(t, "trackers", "g1")).toEqual([]);
  expect(await t.run((ctx) => ctx.db.query("trackerEvents").collect())).toEqual([]);
});

test("adding Otto back on day 20 cancels it, and it survives past day 31", async () => {
  const t = newBackend();
  await addGuild(t);
  await seedEverything(t, "g1");
  await leave(t);

  vi.setSystemTime(START + 20 * DAY);
  await rejoin(t);
  expect(await guildRow(t)).toMatchObject({ active: true });
  expect((await guildRow(t))?.leftAt).toBeUndefined();

  await runDailyJob(t, 31);
  await runDailyJob(t, 60);
  expect(await guildRow(t)).toMatchObject({ active: true });
  expect(await rowsFor(t, "trackers", "g1")).toHaveLength(1);

  // Leaving again starts a new 30 days, from then.
  vi.setSystemTime(START + 61 * DAY);
  await leave(t);
  await runDailyJob(t, 90);
  expect(await guildRow(t)).not.toBeNull();
  await runDailyJob(t, 92);
  expect(await guildRow(t)).toBeNull();
});

test("hearing about the same leave twice doesn't push the date back", async () => {
  const t = newBackend();
  await addGuild(t);
  await leave(t);
  vi.setSystemTime(START + 10 * DAY);
  await leave(t);
  await t.mutation(api.guilds.syncAllFromBot, { secret: SECRET, guilds: [] });
  expect(nearDay((await guildRow(t))?.leftAt, 0)).toBe(true);
});

test("starting up without a server it had marks it as left", async () => {
  const t = newBackend();
  await addGuild(t);
  await t.mutation(api.guilds.syncAllFromBot, { secret: SECRET, guilds: [] });
  expect(await guildRow(t)).toMatchObject({ active: false });
  expect(nearDay((await guildRow(t))?.leftAt, 0)).toBe(true);
});

test("a server Otto is in is never erased, whatever its leftAt says", async () => {
  const t = newBackend();
  await addGuild(t);
  await seedEverything(t, "g1");
  await t.run(async (ctx) => {
    const guild = (await ctx.db.query("guilds").first())!;
    await ctx.db.patch(guild._id, { leftAt: START - 90 * DAY });
  });
  await runDailyJob(t, 40);
  await t.mutation(internal.guildData.purgeGuild, { guildId: "g1" });
  await t.finishAllScheduledFunctions(vi.runAllTimers);
  expect(await guildRow(t)).toMatchObject({ active: true });
  expect(await rowsFor(t, "trackers", "g1")).toHaveLength(1);
});

test("a server that left before leftAt existed gets 30 days from the first run", async () => {
  const t = newBackend();
  await addGuild(t);
  await seedEverything(t, "g1");
  await t.run(async (ctx) => {
    const guild = (await ctx.db.query("guilds").first())!;
    await ctx.db.patch(guild._id, { active: false });
  });

  // Never erased on the run that finds it.
  await runDailyJob(t, 0);
  expect(await guildRow(t)).toMatchObject({ active: false });
  expect(nearDay((await guildRow(t))?.leftAt, 0)).toBe(true);
  expect(await rowsFor(t, "trackers", "g1")).toHaveLength(1);

  await runDailyJob(t, 29);
  expect(await guildRow(t)).not.toBeNull();
  await runDailyJob(t, 31);
  expect(await guildRow(t)).toBeNull();
});

test("a purge that's been told to run does nothing if Otto came back first", async () => {
  const t = newBackend();
  await addGuild(t);
  await seedEverything(t, "g1");
  await leave(t);
  vi.setSystemTime(START + 31 * DAY);
  await t.mutation(internal.guildData.purgeLeft, {});
  // Otto is added back before the scheduled erase gets to run.
  await rejoin(t);
  await t.finishAllScheduledFunctions(vi.runAllTimers);
  expect(await guildRow(t)).toMatchObject({ active: true });
  expect(await rowsFor(t, "trackers", "g1")).toHaveLength(1);
});

test("a delete from 30 days ago doesn't take a server Otto left yesterday", async () => {
  const t = newBackend();
  await addGuild(t);
  const deletionId = await t.run((ctx) =>
    ctx.db.insert("guildDeletions", {
      guildId: "g1",
      archiveKey: "archived:g1:1",
      requestedBy: "42",
      requestedAt: 0,
      purgeAt: START + 30 * DAY,
      status: "pending",
      settings: { timezone: "America/Chicago", weekStart: "monday", managerRoleIds: [] },
    }),
  );
  vi.setSystemTime(START + 29 * DAY);
  await leave(t);
  vi.setSystemTime(START + 30 * DAY);
  await t.mutation(internal.guildData.purge, { deletionId });
  await t.finishAllScheduledFunctions(vi.runAllTimers);
  expect(await t.run((ctx) => ctx.db.get(deletionId))).toMatchObject({ status: "purged" });
  expect(await guildRow(t)).not.toBeNull();

  await runDailyJob(t, 60);
  expect(await guildRow(t)).toBeNull();
  expect(await t.run((ctx) => ctx.db.query("guildDeletions").collect())).toEqual([]);
});

// ------------------------------------------------------- batches

test("a server with more rows than a batch is erased over several runs", async () => {
  const t = newBackend();
  await addGuild(t);
  await t.run(async (ctx) => {
    for (let i = 0; i < 450; i++) {
      await ctx.db.insert("emojiTotals", { guildId: "g1", period: "all", bucket: `b${i}`, emoji: "🙌", count: i });
      await ctx.db.insert("aiAnswerUsage", { guildId: "g1", userId: "u1", at: i });
    }
  });
  await leave(t);
  vi.setSystemTime(START + 31 * DAY);
  await t.mutation(internal.guildData.purgeLeft, {});
  // The first pass can't have taken everything.
  await t.finishInProgressScheduledFunctions();
  expect((await t.run((ctx) => ctx.db.query("emojiTotals").collect())).length).toBeGreaterThan(0);

  await t.finishAllScheduledFunctions(vi.runAllTimers);
  expect(await t.run((ctx) => ctx.db.query("emojiTotals").collect())).toEqual([]);
  expect(await t.run((ctx) => ctx.db.query("aiAnswerUsage").collect())).toEqual([]);
  expect(await guildRow(t)).toBeNull();
});

test("the daily job pages through more servers than it reads at once", async () => {
  const t = newBackend();
  const ids: string[] = [];
  for (let i = 0; i < 45; i++) {
    const id = `old${i}`;
    ids.push(id);
    await addGuild(t, id);
    await leave(t, id);
  }
  // Ones that left recently sit behind them and are left alone.
  vi.setSystemTime(START + 25 * DAY);
  await addGuild(t, "recent");
  await leave(t, "recent");

  await runDailyJob(t, 31);
  for (const id of ids) expect(await guildRow(t, id), id).toBeNull();
  expect(await guildRow(t, "recent")).not.toBeNull();
});

test("guilds are indexed so left ones come back in leftAt order", async () => {
  const t = newBackend();
  const first = await addGuild(t, "a");
  await addGuild(t, "b");
  await t.run(async (ctx) => {
    const rows = await ctx.db.query("guilds").collect();
    for (const row of rows) await ctx.db.patch(row._id, { active: false, leftAt: row.guildId === first ? 5 : undefined });
  });
  const order = await t.run(async (ctx) =>
    (await ctx.db.query("guilds").withIndex("by_active_left", (q) => q.eq("active", false)).collect()).map((g) => g.guildId),
  );
  // No leftAt first, so they get stamped before anything is judged by date.
  expect(order).toEqual(["b", "a"]);
});
