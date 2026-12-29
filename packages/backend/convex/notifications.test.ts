/**
 * The notification center: who a notice reaches (managers who use the
 * dashboard, never anyone else), deduping and throttling, the bell's count,
 * marking read, the three first events (missing permissions, refused posts,
 * limits reached), the notices channel and DMs.
 */
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { api, internal } from "./_generated/api";
import { DAY_MS, NOTICE_MAX_PER_PERSON, NOTICE_RETENTION_MS } from "./lib/notifications";
import { raiseNotice } from "./lib/noticeCenter";
import { OTTO_PERMISSIONS } from "./lib/permissions";
import { addGuild, newBackend, signIn } from "./test.setup";

const SECRET = "test-bot-secret";
const HOUR = 60 * 60 * 1000;
const CHANNEL = "123456789012345678";
const BOT_ID = "999";
const botAdmin = { secret: SECRET, userId: "42", isAdmin: true, roleIds: [] as string[] };
const botMember = { secret: SECRET, userId: "43", isAdmin: false, roleIds: ["role-other"] };

type Backend = ReturnType<typeof newBackend>;

beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(new Date("2026-12-18T15:00:00Z"));
  vi.stubEnv("BOT_SECRET", SECRET);
  vi.stubEnv("DISCORD_BOT_TOKEN", `${btoa(BOT_ID)}.x.y`);
  vi.stubEnv("AUTH_DISCORD_CLIENT_ID", "777");
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

/** Everything Otto asks for except the named permissions, as the bot would report it. */
const without = (...keys: string[]) =>
  OTTO_PERMISSIONS.filter((p) => !keys.includes(p.key))
    .reduce((sum, p) => sum | p.bit, BigInt(0))
    .toString();
const ALL = without();

const report = (t: Backend, permissions: string, guildId = "g1") =>
  t.mutation(api.guilds.reportBotPermissions, { secret: SECRET, guildId, permissions });

/** Someone the dashboard has confirmed as a manager (or not) of a server. */
async function cache(t: Backend, discordId: string, opts: { guildId?: string; canManage?: boolean; ageMs?: number } = {}) {
  await t.run((ctx) =>
    ctx.db.insert("permissionCache", {
      guildId: opts.guildId ?? "g1",
      discordId,
      isMember: true,
      canManage: opts.canManage ?? true,
      isAdmin: opts.canManage ?? true,
      checkedAt: Date.now() - (opts.ageMs ?? 0),
    }),
  );
}

const rowsOf = (t: Backend, userId: string) =>
  t.run((ctx) =>
    ctx.db
      .query("notifications")
      .withIndex("by_user_last", (q) => q.eq("userId", userId))
      .collect(),
  );
const countsOf = (t: Backend, userId: string) =>
  t.run((ctx) =>
    ctx.db
      .query("notificationCounts")
      .withIndex("by_user", (q) => q.eq("userId", userId))
      .unique(),
  );

/** A server whose Otto role lacks View Channels, found out the way it is in life: the bot reports. */
async function missingViewChannel(t: Backend) {
  await report(t, without("viewChannel"));
}

/**
 * Fake Discord. Posts are recorded by channel. DMs open or closed. `manages` is
 * who Discord says can manage g1 (everyone else is an ordinary member).
 */
function fakeDiscord(opts: { dmsOpen?: boolean; manages?: string[]; refuse?: string[] } = {}) {
  const posts: { channel: string; body: { content?: string; components?: unknown[] } }[] = [];
  const json = (data: unknown) =>
    new Response(JSON.stringify(data), { status: 200, headers: { "Content-Type": "application/json" } });
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: string, init: RequestInit = {}) => {
      const path = url.replace("https://discord.com/api/v10", "");
      if (path === "/users/@me/channels") {
        return opts.dmsOpen ? json({ id: "dm-channel" }) : new Response("closed", { status: 403 });
      }
      const post = /^\/channels\/([^/]+)\/messages$/.exec(path);
      if (post && init.method === "POST") {
        if (opts.refuse?.includes(post[1])) return new Response(JSON.stringify({ code: 50013 }), { status: 403 });
        posts.push({ channel: post[1], body: JSON.parse(String(init.body)) });
        return json({ id: `m${posts.length}` });
      }
      if (path === "/guilds/g1") {
        return json({
          id: "g1",
          owner_id: "1",
          roles: [{ id: "g1", name: "@everyone", color: 0, position: 0, permissions: "0", managed: false }],
        });
      }
      const member = /^\/guilds\/g1\/members\/(\d+)$/.exec(path);
      if (member) {
        const manages = opts.manages?.includes(member[1]);
        // Owners count as managers, so make the server's owner the person who should manage.
        return json({ roles: manages ? ["role-managers"] : [] });
      }
      return new Response("not faked", { status: 500 });
    }),
  );
  return posts;
}

async function settle(t: Backend) {
  await t.finishAllScheduledFunctions(vi.runAllTimers);
}

// ------------------------------------------------------------ who it reaches

test("missing permissions reach the server's recent managers and nobody else", async () => {
  const t = newBackend();
  await addGuild(t);
  await addGuild(t, "g2");
  await cache(t, "100");
  await cache(t, "101");
  await cache(t, "102", { canManage: false }); // an ordinary member who opened the dashboard
  await cache(t, "103", { ageMs: 15 * DAY_MS }); // hasn't been confirmed in weeks
  await cache(t, "104", { guildId: "g2" }); // manages another server
  await missingViewChannel(t);

  expect(await rowsOf(t, "100")).toHaveLength(1);
  expect(await rowsOf(t, "101")).toHaveLength(1);
  for (const nobody of ["102", "103", "104"]) expect(await rowsOf(t, nobody)).toHaveLength(0);

  const [row] = await rowsOf(t, "100");
  expect(row).toMatchObject({
    kind: "missingPermissions",
    guildId: "g1",
    title: "Otto needs more permissions",
    href: "/g/g1",
    count: 1,
  });
  expect(row.body).toContain("View Channels");
  expect((await countsOf(t, "100"))?.unread).toBe(1);
});

test("nothing is written for a server Otto has left", async () => {
  const t = newBackend();
  await addGuild(t);
  await cache(t, "100");
  await t.run(async (ctx) => {
    const guild = await ctx.db.query("guilds").first();
    await ctx.db.patch(guild!._id, { active: false });
  });
  await missingViewChannel(t);
  expect(await rowsOf(t, "100")).toHaveLength(0);
});

test("losing manager access takes that server's notifications out of the bell", async () => {
  const t = newBackend();
  await addGuild(t);
  await addGuild(t, "g2");
  await cache(t, "100");
  await cache(t, "100", { guildId: "g2" });
  await missingViewChannel(t);
  await report(t, without("viewChannel"), "g2");
  expect(await rowsOf(t, "100")).toHaveLength(2);

  await t.mutation(internal.access.writePermission, {
    guildId: "g1",
    discordId: "100",
    isMember: true,
    canManage: false,
    isAdmin: false,
  });
  const left = await rowsOf(t, "100");
  expect(left.map((r) => r.guildId)).toEqual(["g2"]);
  expect(await countsOf(t, "100")).toMatchObject({ unread: 1, total: 1 });
});

// ------------------------------------------------------------ dedupe and throttle

test("the same problem inside a day adds nothing, and after a day it counts up", async () => {
  const t = newBackend();
  await addGuild(t);
  await cache(t, "100");
  await missingViewChannel(t);
  const [first] = await rowsOf(t, "100");
  // Another report with the same missing list (an unrelated permission changed).
  vi.advanceTimersByTime(HOUR);
  await report(t, (BigInt(without("viewChannel")) | (1n << 40n)).toString());
  const [again] = await rowsOf(t, "100");
  expect(again).toMatchObject({ count: 1, lastAt: first.lastAt });

  // A day later it's still broken: one more alert, counted up, unread again.
  await t.mutation(api.notifications.markAllRead, {}).catch(() => {});
  vi.advanceTimersByTime(DAY_MS);
  await report(t, (BigInt(without("viewChannel")) | (1n << 41n)).toString());
  const rows = await rowsOf(t, "100");
  expect(rows).toHaveLength(1);
  expect(rows[0].count).toBe(2);
  expect((await countsOf(t, "100"))?.unread).toBe(1);
});

test("a different missing permission alerts at once", async () => {
  const t = newBackend();
  await addGuild(t);
  await cache(t, "100");
  await missingViewChannel(t);
  vi.advanceTimersByTime(HOUR);
  await report(t, without("viewChannel", "embedLinks"));
  const [row] = await rowsOf(t, "100");
  expect(row.count).toBe(2);
  expect(row.body).toContain("Embed Links");
});

test("a problem that fixes itself shows as Fixed and stops counting, and alerts at once if it returns", async () => {
  const t = newBackend();
  await addGuild(t);
  await cache(t, "100");
  await missingViewChannel(t);
  expect((await countsOf(t, "100"))?.unread).toBe(1);

  vi.advanceTimersByTime(HOUR);
  await report(t, ALL);
  const [fixed] = await rowsOf(t, "100");
  expect(fixed.fixedAt).toBeDefined();
  expect(fixed.readAt).toBeDefined();
  expect((await countsOf(t, "100"))?.unread).toBe(0);

  // It comes back within the day: it alerts anyway, because it was fixed in between.
  vi.advanceTimersByTime(HOUR);
  await missingViewChannel(t);
  const [back] = await rowsOf(t, "100");
  expect(back.count).toBe(2);
  expect(back.fixedAt).toBeUndefined();
  expect(back.readAt).toBeUndefined();
  expect((await countsOf(t, "100"))?.unread).toBe(1);
});

test("a person keeps at most 200 notifications, and the oldest go first", async () => {
  const t = newBackend();
  await addGuild(t);
  await cache(t, "100");
  await t.run(async (ctx) => {
    for (let i = 0; i < NOTICE_MAX_PER_PERSON + 5; i++) {
      await raiseNotice(ctx, {
        guildId: "g1",
        kind: "limitReached",
        key: `limit:${i}`,
        data: { subject: "trackers", max: i + 1 },
      });
    }
  });
  const rows = await rowsOf(t, "100");
  expect(rows).toHaveLength(NOTICE_MAX_PER_PERSON);
  expect(rows.some((r) => r.key === "limit:0")).toBe(false);
  expect(rows.some((r) => r.key === `limit:${NOTICE_MAX_PER_PERSON + 4}`)).toBe(true);
  expect(await countsOf(t, "100")).toMatchObject({ unread: NOTICE_MAX_PER_PERSON, total: NOTICE_MAX_PER_PERSON });
});

const raiseLimit = (t: Backend) =>
  t.run((ctx) =>
    raiseNotice(ctx, { guildId: "g1", kind: "limitReached", key: "limit:trackers", data: { subject: "trackers", max: 5 } }),
  );

test("the daily prune deletes a normal notification 30 days after it last came up and fixes the counts", async () => {
  const t = newBackend();
  await addGuild(t);
  await cache(t, "100");
  await raiseLimit(t);
  expect((await countsOf(t, "100"))?.total).toBe(1);

  vi.advanceTimersByTime(NOTICE_RETENTION_MS - HOUR);
  await t.mutation(internal.notifications.prune, {});
  expect(await rowsOf(t, "100")).toHaveLength(1);

  vi.advanceTimersByTime(2 * HOUR);
  await t.mutation(internal.notifications.prune, {});
  expect(await rowsOf(t, "100")).toHaveLength(0);
  expect(await countsOf(t, "100")).toMatchObject({ unread: 0, total: 0 });
  expect(await t.run((ctx) => ctx.db.query("noticeState").collect())).toHaveLength(0);
});

test("a high-severity problem that's still outstanding is never pruned, and is kept 30 days after it's fixed", async () => {
  const t = newBackend();
  await addGuild(t);
  await cache(t, "100");
  await missingViewChannel(t);
  await raiseLimit(t);

  // Three months on: the limit's gone, the permission problem is still there.
  vi.advanceTimersByTime(90 * DAY_MS);
  await t.mutation(internal.notifications.prune, {});
  const rows = await rowsOf(t, "100");
  expect(rows.map((r) => r.kind)).toEqual(["missingPermissions"]);
  expect(await t.run((ctx) => ctx.db.query("noticeState").collect())).toHaveLength(1);
  expect(await countsOf(t, "100")).toMatchObject({ unread: 1, total: 1 });

  // Fixed: it stays as Fixed for the usual 30 days, then goes.
  await report(t, ALL);
  vi.advanceTimersByTime(NOTICE_RETENTION_MS - HOUR);
  await t.mutation(internal.notifications.prune, {});
  expect(await rowsOf(t, "100")).toHaveLength(1);
  vi.advanceTimersByTime(2 * HOUR);
  await t.mutation(internal.notifications.prune, {});
  expect(await rowsOf(t, "100")).toHaveLength(0);
  expect(await t.run((ctx) => ctx.db.query("noticeState").collect())).toHaveLength(0);
});

test("past the cap, an outstanding high-severity notification is the last one dropped", async () => {
  const t = newBackend();
  await addGuild(t);
  await cache(t, "100");
  await missingViewChannel(t);
  await t.run(async (ctx) => {
    for (let i = 0; i < NOTICE_MAX_PER_PERSON + 5; i++) {
      await raiseNotice(ctx, {
        guildId: "g1",
        kind: "limitReached",
        key: `limit:${i}`,
        data: { subject: "trackers", max: i + 1 },
      });
    }
  });
  const rows = await rowsOf(t, "100");
  expect(rows).toHaveLength(NOTICE_MAX_PER_PERSON);
  expect(rows.some((r) => r.kind === "missingPermissions")).toBe(true);
});

test("a manager who comes back after a long time is shown what's still broken, but not what has passed", async () => {
  const t = newBackend();
  await addGuild(t);
  // Their last check is a month old, so a new problem doesn't reach them.
  await cache(t, "100", { ageMs: 30 * DAY_MS });
  await missingViewChannel(t);
  await raiseLimit(t);
  expect(await rowsOf(t, "100")).toHaveLength(0);

  // They open the dashboard: Discord confirms they still manage the server.
  await t.mutation(internal.access.writePermission, {
    guildId: "g1",
    discordId: "100",
    isMember: true,
    canManage: true,
    isAdmin: true,
  });
  const rows = await rowsOf(t, "100");
  expect(rows).toHaveLength(1);
  expect(rows[0]).toMatchObject({ kind: "missingPermissions", count: 1, href: "/g/g1" });
  expect(rows[0].readAt).toBeUndefined();
  expect(await countsOf(t, "100")).toMatchObject({ unread: 1, total: 1 });

  // A check a day later doesn't add it again.
  vi.advanceTimersByTime(DAY_MS);
  await t.mutation(internal.access.writePermission, {
    guildId: "g1",
    discordId: "100",
    isMember: true,
    canManage: true,
    isAdmin: true,
  });
  expect(await rowsOf(t, "100")).toHaveLength(1);
});

test("a manager who has just been given the role is shown what's still broken, but not what's been fixed", async () => {
  const t = newBackend();
  await addGuild(t);
  const becomeManager = (discordId: string) =>
    t.mutation(internal.access.writePermission, { guildId: "g1", discordId, isMember: true, canManage: true, isAdmin: true });

  await missingViewChannel(t);
  await becomeManager("200");
  expect(await rowsOf(t, "200")).toHaveLength(1);

  await report(t, ALL);
  await becomeManager("300");
  expect(await rowsOf(t, "300")).toHaveLength(0);
});

// ------------------------------------------------------------ the bell

test("the bell counts unread, and reading, unreading and mark all read keep it in step", async () => {
  const t = newBackend();
  await addGuild(t);
  const { as, discordId } = await signIn(t, { discordId: "100" });
  await cache(t, discordId);
  await missingViewChannel(t);
  await t.run((ctx) =>
    raiseNotice(ctx, { guildId: "g1", kind: "limitReached", key: "limit:trackers", data: { subject: "trackers", max: 5 } }),
  );

  expect(await as.query(api.notifications.unreadCount, {})).toBe(2);
  const recent = await as.query(api.notifications.recent, {});
  expect(recent).toHaveLength(2);
  expect(recent[0]).toMatchObject({ guildName: "Test Server", read: false, fixed: false });

  await as.mutation(api.notifications.markRead, { id: recent[0]._id });
  await as.mutation(api.notifications.markRead, { id: recent[0]._id }); // twice changes nothing
  expect(await as.query(api.notifications.unreadCount, {})).toBe(1);
  await as.mutation(api.notifications.markUnread, { id: recent[0]._id });
  expect(await as.query(api.notifications.unreadCount, {})).toBe(2);

  const unread = await as.query(api.notifications.list, {
    unreadOnly: true,
    paginationOpts: { numItems: 10, cursor: null },
  });
  expect(unread.page).toHaveLength(2);
  await as.mutation(api.notifications.markAllRead, {});
  expect(await as.query(api.notifications.unreadCount, {})).toBe(0);
  const none = await as.query(api.notifications.list, { unreadOnly: true, paginationOpts: { numItems: 10, cursor: null } });
  expect(none.page).toHaveLength(0);
  const all = await as.query(api.notifications.list, { paginationOpts: { numItems: 10, cursor: null } });
  expect(all.page).toHaveLength(2);
});

test("nobody can read or change someone else's notifications, and signed-out callers get nothing", async () => {
  const t = newBackend();
  await addGuild(t);
  const mine = await signIn(t, { discordId: "100" });
  const theirs = await signIn(t, { discordId: "101" });
  await cache(t, "100");
  await missingViewChannel(t);
  const [row] = await mine.as.query(api.notifications.recent, {});

  expect(await theirs.as.query(api.notifications.recent, {})).toEqual([]);
  expect(await theirs.as.query(api.notifications.unreadCount, {})).toBe(0);
  await expect(theirs.as.mutation(api.notifications.markRead, { id: row._id })).rejects.toThrow(/gone/);
  await expect(t.mutation(api.notifications.markAllRead, {})).rejects.toThrow(/Sign in/);
  expect(await t.query(api.notifications.unreadCount, {})).toBe(0);
  expect(await mine.as.query(api.notifications.unreadCount, {})).toBe(1);
});

// ------------------------------------------------------------ refused posts

const where = { guildId: "g1", feature: "liveAlerts" as const, channelId: "c1" };

test("a refused post notifies once however often it fails, adds what's missing, and is Fixed when a post works", async () => {
  const t = newBackend();
  await addGuild(t);
  await cache(t, "100");
  for (let i = 0; i < 5; i++) {
    await t.mutation(internal.postFailures.record, { ...where, reason: "missingPermissions" });
    vi.advanceTimersByTime(60 * 1000);
  }
  const rows = await rowsOf(t, "100");
  expect(rows).toHaveLength(1);
  expect(rows[0]).toMatchObject({ kind: "postFailure", title: "Otto can't post live alerts", href: "/g/g1/streams", count: 1 });

  await t.mutation(internal.postFailures.setMissing, { ...where, missing: ["Send Messages", "Embed Links"] });
  expect((await rowsOf(t, "100"))[0].body).toBe("Open the channel's settings, go to Permissions, and allow Otto's role to Send Messages and Embed Links. The Live alerts page shows which channel.");
  expect((await countsOf(t, "100"))?.unread).toBe(1);

  await t.mutation(internal.postFailures.clear, where);
  const [fixed] = await rowsOf(t, "100");
  expect(fixed.fixedAt).toBeDefined();
  expect((await countsOf(t, "100"))?.unread).toBe(0);
});

test("a failing channel alerts again a day later, and each channel is its own notification", async () => {
  const t = newBackend();
  await addGuild(t);
  await cache(t, "100");
  await t.mutation(internal.postFailures.record, { ...where, reason: "missingPermissions" });
  await t.mutation(internal.postFailures.record, { ...where, channelId: "c2", reason: "unknownChannel" });
  expect(await rowsOf(t, "100")).toHaveLength(2);

  vi.advanceTimersByTime(DAY_MS + 1000);
  await t.mutation(internal.postFailures.record, { ...where, reason: "missingPermissions" });
  const rows = await rowsOf(t, "100");
  expect(rows.find((r) => r.key === "postFailure:liveAlerts:c1")?.count).toBe(2);
  expect(rows.find((r) => r.key === "postFailure:liveAlerts:c2")?.count).toBe(1);
});

// ------------------------------------------------------------ limits

async function override(t: Backend, key: string, value: number) {
  await t.run((ctx) =>
    ctx.db.insert("limitOverrides", { key, guildId: "g1", value, updatedBy: "staff", updatedAt: 0 }),
  );
}

test("using up a daily limit notifies once, and refused tries after that add nothing", async () => {
  const t = newBackend();
  await addGuild(t);
  await cache(t, "100");
  await override(t, "aiAnswersPerDay", 2);
  await override(t, "aiAnswersPerPerson", 100);
  await override(t, "aiAnswerCooldownSeconds", 0);

  await t.mutation(internal.replies.reserve, { guildId: "g1", userId: "7" });
  expect(await rowsOf(t, "100")).toHaveLength(0); // one left
  await t.mutation(internal.replies.reserve, { guildId: "g1", userId: "7" });
  const [row] = await rowsOf(t, "100");
  expect(row).toMatchObject({
    kind: "limitReached",
    title: "This server used all 2 AI answers it gets a day",
    href: "/g/g1/settings",
    count: 1,
  });

  // People keep asking and get refused; the managers are not told again.
  for (let i = 0; i < 5; i++) {
    await expect(t.mutation(internal.replies.reserve, { guildId: "g1", userId: "7" })).rejects.toThrow(/used its 2 AI answers/);
  }
  expect(await rowsOf(t, "100")).toHaveLength(1);
  expect((await rowsOf(t, "100"))[0].count).toBe(1);
  expect((await countsOf(t, "100"))?.unread).toBe(1);
});

test("a limit that isn't reached, or is off, says nothing, and the owner's use doesn't count", async () => {
  const t = newBackend();
  await addGuild(t);
  await cache(t, "100");
  vi.stubEnv("OTTO_OWNER_DISCORD_ID", "7");
  await override(t, "aiAnswersPerDay", 1);
  await t.mutation(internal.replies.reserve, { guildId: "g1", userId: "7" }); // the owner skips limits
  expect(await rowsOf(t, "100")).toHaveLength(0);

  await override(t, "summariesPerDay", 0); // turned off, not "used up"
  await expect(t.mutation(internal.summaries.reserve, { guildId: "g1", userId: "8" })).rejects.toThrow();
  expect(await rowsOf(t, "100")).toHaveLength(0);
});

test("using up the day's summaries notifies once", async () => {
  const t = newBackend();
  await addGuild(t);
  await cache(t, "100");
  await t.run(async (ctx) => {
    const guild = await ctx.db.query("guilds").first();
    await ctx.db.patch(guild!._id, { summaries: true });
  });
  await override(t, "summariesPerDay", 1);
  await override(t, "summaryCooldownSeconds", 0);
  await t.mutation(internal.summaries.reserve, { guildId: "g1", userId: "8" });
  const [row] = await rowsOf(t, "100");
  expect(row.title).toBe("This server used all 1 AI summaries it gets a day");
  expect(row.href).toBe("/g/g1/summaries");
  await expect(t.mutation(internal.summaries.reserve, { guildId: "g1", userId: "9" })).rejects.toThrow(/used its 1 summaries/);
  expect(await rowsOf(t, "100")).toHaveLength(1);
});

test("reaching the server's saved reply count notifies, and the one after it is refused quietly", async () => {
  const t = newBackend();
  await addGuild(t);
  await cache(t, "100");
  await override(t, "savedRepliesPerServer", 2);
  const save = (name: string) =>
    t.mutation(api.replies.save, { guildId: "g1", bot: botAdmin, name, triggers: [name], reply: "hi" });
  await save("one");
  expect(await rowsOf(t, "100")).toHaveLength(0);
  await save("two");
  const [row] = await rowsOf(t, "100");
  expect(row.title).toBe("This server is at its limit of 2 saved replies");
  expect(row.href).toBe("/g/g1/replies");
  await expect(save("three")).rejects.toThrow(/can have 2 saved replies/);
  expect(await rowsOf(t, "100")).toHaveLength(1);
});

// ------------------------------------------------------------ the notices channel

test("only managers set the notices channel, and it's off until they do", async () => {
  const t = newBackend();
  await addGuild(t);
  expect((await t.query(api.guilds.getSettings, { guildId: "g1", bot: botAdmin })).noticesChannelId).toBeNull();

  await expect(
    t.mutation(api.guilds.updateSettings, { guildId: "g1", bot: botMember, noticesChannelId: CHANNEL }),
  ).rejects.toThrow(/bot managers can do this/);
  await expect(
    t.mutation(api.guilds.updateSettings, { guildId: "g1", bot: botAdmin, noticesChannelId: "general" }),
  ).rejects.toThrow(/isn't a channel/);

  await t.mutation(api.guilds.updateSettings, { guildId: "g1", bot: botAdmin, noticesChannelId: CHANNEL });
  expect((await t.query(api.guilds.getSettings, { guildId: "g1", bot: botAdmin })).noticesChannelId).toBe(CHANNEL);
  await t.mutation(api.guilds.updateSettings, { guildId: "g1", bot: botAdmin, noticesChannelId: null });
  expect((await t.query(api.guilds.getSettings, { guildId: "g1", bot: botAdmin })).noticesChannelId).toBeNull();
});

test("with no notices channel nothing is posted in the server", async () => {
  const t = newBackend();
  await addGuild(t);
  const posts = fakeDiscord();
  await missingViewChannel(t);
  await settle(t);
  expect(posts).toEqual([]);
});

test("permission problems post once in the notices channel with an Update permissions button, and never repeat inside a day", async () => {
  const t = newBackend();
  await addGuild(t);
  const posts = fakeDiscord();
  await t.mutation(api.guilds.updateSettings, { guildId: "g1", bot: botAdmin, noticesChannelId: CHANNEL });
  await missingViewChannel(t);
  await settle(t);

  expect(posts).toHaveLength(1);
  expect(posts[0].channel).toBe(CHANNEL);
  expect(posts[0].body.content).toBe(
    "Otto needs more permissions. Missing: View Channels. Someone with Manage Server can approve them.",
  );
  const button = (posts[0].body.components as { components: { label: string; url: string; style: number }[] }[])[0].components[0];
  expect(button).toMatchObject({ label: "Update permissions", style: 5 });
  expect(button.url).toContain("client_id=777");
  expect(button.url).toContain("guild_id=g1");

  // The same problem a few hours later: nothing more.
  vi.advanceTimersByTime(3 * HOUR);
  await report(t, (BigInt(without("viewChannel")) | (1n << 40n)).toString());
  await settle(t);
  expect(posts).toHaveLength(1);
});

test("a refused post is posted with the channel as a mention, and it's posted again once fixed and broken again", async () => {
  const t = newBackend();
  await addGuild(t);
  const posts = fakeDiscord();
  await t.mutation(api.guilds.updateSettings, { guildId: "g1", bot: botAdmin, noticesChannelId: CHANNEL });
  await t.mutation(internal.postFailures.record, { ...where, channelId: "555", reason: "missingPermissions" });
  await settle(t);
  expect(posts).toHaveLength(1);
  expect(posts[0].body.content).toBe(
    "Otto can't post live alerts in <#555>. Open <#555>'s settings, go to Permissions, and allow Otto's role to View Channel, Send Messages and Embed Links.",
  );
  expect(posts[0].body.components).toBeUndefined();

  await t.mutation(internal.postFailures.clear, { ...where, channelId: "555" });
  vi.advanceTimersByTime(HOUR);
  await t.mutation(internal.postFailures.record, { ...where, channelId: "555", reason: "missingPermissions" });
  await settle(t);
  expect(posts).toHaveLength(2);
});

test("the notices channel gets at most five posts an hour", async () => {
  const t = newBackend();
  await addGuild(t);
  const posts = fakeDiscord();
  await t.mutation(api.guilds.updateSettings, { guildId: "g1", bot: botAdmin, noticesChannelId: CHANNEL });
  for (let i = 0; i < 8; i++) {
    await t.mutation(internal.postFailures.record, { ...where, channelId: `c${i}`, reason: "missingPermissions" });
  }
  await settle(t);
  expect(posts).toHaveLength(5);

  vi.advanceTimersByTime(HOUR + 1000);
  await t.mutation(internal.postFailures.record, { ...where, channelId: "c9", reason: "missingPermissions" });
  await settle(t);
  expect(posts).toHaveLength(6);
});

test("if Otto can't post in the notices channel, it makes no notification of that", async () => {
  const t = newBackend();
  await addGuild(t);
  await cache(t, "100");
  fakeDiscord({ refuse: [CHANNEL] });
  await t.mutation(api.guilds.updateSettings, { guildId: "g1", bot: botAdmin, noticesChannelId: CHANNEL });
  await missingViewChannel(t);
  await settle(t);

  // Just the one problem, in the bell; nothing about the channel, and no post failure recorded.
  expect((await rowsOf(t, "100")).map((r) => r.kind)).toEqual(["missingPermissions"]);
  expect(await t.run((ctx) => ctx.db.query("postFailures").collect())).toEqual([]);
});

// ------------------------------------------------------------ DMs

test("DMs are off until someone turns them on, per kind", async () => {
  const t = newBackend();
  await addGuild(t);
  const me = await signIn(t, { discordId: "100" });
  await cache(t, "100");
  const posts = fakeDiscord({ dmsOpen: true, manages: ["100"] });

  expect((await me.as.query(api.notifications.preferences, {}))?.kinds.filter((k) => k.audience === "managers").every((k) => !k.dm)).toBe(true);
  await missingViewChannel(t);
  await settle(t);
  expect(posts).toEqual([]);

  await me.as.mutation(api.notifications.setDm, { kind: "missingPermissions", on: true });
  const prefs = await me.as.query(api.notifications.preferences, {});
  expect(prefs?.kinds.find((k) => k.kind === "missingPermissions")?.dm).toBe(true);
  expect(prefs?.kinds.find((k) => k.kind === "postFailure")?.dm).toBe(false);

  vi.advanceTimersByTime(HOUR);
  await report(t, without("viewChannel", "embedLinks"));
  await settle(t);
  expect(posts).toHaveLength(1);
  expect(posts[0].channel).toBe("dm-channel");
  expect(posts[0].body.content).toContain("**Test Server**");
  expect(posts[0].body.content).toContain("Otto needs more permissions.");

  // A kind they didn't turn on stays quiet.
  await t.mutation(internal.postFailures.record, { ...where, reason: "missingPermissions" });
  await settle(t);
  expect(posts).toHaveLength(1);
});

test("a person gets one DM an hour at most, and the rest wait in the bell", async () => {
  const t = newBackend();
  await addGuild(t);
  const me = await signIn(t, { discordId: "100" });
  await cache(t, "100");
  const posts = fakeDiscord({ dmsOpen: true, manages: ["100"] });
  await me.as.mutation(api.notifications.setDm, { kind: "postFailure", on: true });

  await t.mutation(internal.postFailures.record, { ...where, channelId: "c1", reason: "missingPermissions" });
  await t.mutation(internal.postFailures.record, { ...where, channelId: "c2", reason: "missingPermissions" });
  await settle(t);
  expect(posts).toHaveLength(1);
  expect(await rowsOf(t, "100")).toHaveLength(2);

  vi.advanceTimersByTime(HOUR + 1000);
  await t.mutation(internal.postFailures.record, { ...where, channelId: "c3", reason: "missingPermissions" });
  await settle(t);
  expect(posts).toHaveLength(2);
});

test("someone Discord no longer lists as a manager gets no DM and loses the server's notifications", async () => {
  const t = newBackend();
  await addGuild(t);
  const me = await signIn(t, { discordId: "100" });
  await cache(t, "100"); // the dashboard's cache is out of date
  const posts = fakeDiscord({ dmsOpen: true, manages: [] });
  await me.as.mutation(api.notifications.setDm, { kind: "missingPermissions", on: true });

  await missingViewChannel(t);
  await settle(t);
  expect(posts).toEqual([]);
  expect(await rowsOf(t, "100")).toHaveLength(0);
  expect(await me.as.query(api.notifications.unreadCount, {})).toBe(0);
});

test("a closed DM is remembered and shown on the settings card", async () => {
  const t = newBackend();
  await addGuild(t);
  const me = await signIn(t, { discordId: "100" });
  await cache(t, "100");
  fakeDiscord({ dmsOpen: false, manages: ["100"] });
  await me.as.mutation(api.notifications.setDm, { kind: "missingPermissions", on: true });
  expect((await me.as.query(api.notifications.preferences, {}))?.dmsClosed).toBe(false);

  await missingViewChannel(t);
  await settle(t);
  expect((await me.as.query(api.notifications.preferences, {}))?.dmsClosed).toBe(true);
  expect(await rowsOf(t, "100")).toHaveLength(1); // still in the bell
});

test("DM settings need a sign in", async () => {
  const t = newBackend();
  await expect(t.mutation(api.notifications.setDm, { kind: "postFailure", on: true })).rejects.toThrow(/Sign in/);
  expect(await t.query(api.notifications.preferences, {})).toBeNull();
});
