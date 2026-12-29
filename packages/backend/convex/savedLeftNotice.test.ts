/**
 * When Otto leaves a server, everyone who saved a message from it is told,
 * once: in the bell, and by DM unless they turned that off. Managers who never
 * saved anything aren't. Otto coming back marks it Fixed.
 */
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { api, internal } from "./_generated/api";
import { DAY_MS, NOTICE_DM_GAP_MS, NOTICE_LEFT_DELAY_MS, NOTICE_USER_BATCH, NOTICE_USER_MAX } from "./lib/notifications";
import { addGuild, newBackend, signIn } from "./test.setup";

const SECRET = "test-bot-secret";
const START = new Date("2026-12-18T15:00:00Z");
type Backend = ReturnType<typeof newBackend>;

beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(START);
  vi.stubEnv("BOT_SECRET", SECRET);
  vi.stubEnv("DISCORD_BOT_TOKEN", `${btoa("999")}.x.y`);
  vi.stubEnv("SITE_URL", "https://otto.test");
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

/** Fake Discord: DMs open or closed, and what Otto sent. */
function fakeDiscord(opts: { dmsOpen?: boolean } = { dmsOpen: true }) {
  const dms: { to: string; content?: string }[] = [];
  // The "sign in to see your saves" nudge goes by DM too; these tests are about the leave notice.
  let last = "";
  const json = (data: unknown) => new Response(JSON.stringify(data), { status: 200, headers: { "Content-Type": "application/json" } });
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: string, init: RequestInit = {}) => {
      const path = url.replace("https://discord.com/api/v10", "");
      if (path === "/users/@me/channels") {
        if (!opts.dmsOpen) return new Response("closed", { status: 403 });
        last = JSON.parse(String(init.body)).recipient_id;
        return json({ id: `dm-${last}` });
      }
      if (/^\/channels\/dm-\d+\/messages$/.test(path) && init.method === "POST") {
        const content: string = JSON.parse(String(init.body)).content;
        if (content.includes("Otto was removed")) dms.push({ to: path.split("/")[2].slice(3), content });
        return json({ id: "m" });
      }
      return new Response("not faked", { status: 500 });
    }),
  );
  return dms;
}

/** Someone saved a message from a server, as the bot reports it when they react 🔖. */
async function save(t: Backend, userId: string, guildId = "g1", messageId = `m-${userId}`) {
  await t.mutation(api.saved.saveFromBot, {
    secret: SECRET,
    guildId,
    channelId: "c1",
    channelName: "general",
    messageId,
    userId,
    author: { id: "2000", name: "Sam" },
    content: "worth keeping",
    attachments: 0,
    postedAt: 0,
  });
}

const leave = (t: Backend, guildId = "g1") => t.mutation(api.guilds.leaveFromBot, { secret: SECRET, guildId });
const rejoin = (t: Backend, guildId = "g1") =>
  t.mutation(api.guilds.syncFromBot, { secret: SECRET, guild: { guildId, name: "Test Server" } });
const rowsOf = (t: Backend, userId: string) =>
  t.run((ctx) => ctx.db.query("notifications").withIndex("by_user_last", (q) => q.eq("userId", userId)).collect());
const countOf = (t: Backend, userId: string) =>
  t.run(async (ctx) => (await ctx.db.query("notificationCounts").withIndex("by_user", (q) => q.eq("userId", userId)).unique())?.unread ?? 0);

/** Time passes and the scheduled work runs, the way the deployment does it. */
async function settle(t: Backend, ms = NOTICE_LEFT_DELAY_MS + 1000) {
  vi.advanceTimersByTime(ms);
  await t.finishAllScheduledFunctions(() => vi.advanceTimersByTime(60 * 1000));
}

test("everyone who saved a message from the server gets one notice, and nobody else does", async () => {
  const t = newBackend();
  await addGuild(t);
  await addGuild(t, "g2");
  fakeDiscord({ dmsOpen: false });
  await save(t, "100");
  await save(t, "100", "g1", "m-second"); // two saves, still one notice
  await save(t, "101");
  await save(t, "102", "g2"); // saved from another server
  // A manager of g1 who never saved anything, and an ordinary member who didn't.
  await t.run((ctx) =>
    ctx.db.insert("permissionCache", { guildId: "g1", discordId: "200", isMember: true, canManage: true, isAdmin: true, checkedAt: Date.now() }),
  );

  await leave(t);
  await settle(t);

  for (const id of ["100", "101"]) {
    const rows = await rowsOf(t, id);
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ kind: "savedMessagesLeft", guildId: "g1", href: "/me/saved", count: 1 });
    expect(rows[0].title).toBe("Otto was removed from Test Server");
    expect(await countOf(t, id)).toBe(1);
  }
  expect(await rowsOf(t, "102")).toEqual([]);
  expect(await rowsOf(t, "200")).toEqual([]);
});

test("the words say when the data is erased and what stays", async () => {
  const t = newBackend();
  await addGuild(t);
  fakeDiscord({ dmsOpen: false });
  await save(t, "100");
  await leave(t);
  await settle(t);
  const [row] = await rowsOf(t, "100");
  // Left on December 18, erased 30 days later.
  expect(row.body).toContain("still on your Saved page");
  expect(row.body).toContain("January 17");
  expect(row.body).toContain("unless it's added back");
  expect(row.body).toContain("name and picture are gone");
});

test("hearing about the leave twice tells nobody twice, and it isn't sent for a server that comes straight back", async () => {
  const t = newBackend();
  await addGuild(t);
  fakeDiscord({ dmsOpen: false });
  await save(t, "100");

  // Removed from the dashboard, then Discord's own event.
  await leave(t);
  await leave(t);
  await settle(t);
  expect(await rowsOf(t, "100")).toHaveLength(1);
  expect(await countOf(t, "100")).toBe(1);

  // A restart that briefly missed the server: back before anything is sent.
  await addGuild(t, "g2");
  await save(t, "101", "g2");
  await leave(t, "g2");
  await rejoin(t, "g2");
  await settle(t);
  expect(await rowsOf(t, "101")).toEqual([]);
});

test("leaving again later is a new notice", async () => {
  const t = newBackend();
  await addGuild(t);
  fakeDiscord({ dmsOpen: false });
  await save(t, "100");
  await leave(t);
  await settle(t);
  await rejoin(t);
  await settle(t);
  vi.advanceTimersByTime(3 * DAY_MS);
  await leave(t);
  await settle(t);

  const rows = await rowsOf(t, "100");
  expect(rows).toHaveLength(2);
  expect(rows.filter((r) => r.fixedAt === undefined)).toHaveLength(1);
  expect(await countOf(t, "100")).toBe(1);
});

test("Otto coming back marks it Fixed, read, and says so", async () => {
  const t = newBackend();
  await addGuild(t);
  fakeDiscord({ dmsOpen: false });
  const me = await signIn(t, { discordId: "100" });
  await save(t, "100");
  await leave(t);
  await settle(t);
  expect(await me.as.query(api.notifications.unreadCount, {})).toBe(1);

  await rejoin(t);
  await settle(t);
  const [row] = await rowsOf(t, "100");
  expect(row.fixedAt).toBeDefined();
  expect(row.readAt).toBeDefined();
  expect(row.title).toBe("Otto is back in Test Server");
  expect(await me.as.query(api.notifications.unreadCount, {})).toBe(0);
  const list = await me.as.query(api.notifications.list, { paginationOpts: { numItems: 10, cursor: null } });
  expect(list.page.map((n) => ({ title: n.title, fixed: n.fixed }))).toEqual([{ title: "Otto is back in Test Server", fixed: true }]);
});

test("a member who manages nothing sees it in the bell and the list", async () => {
  const t = newBackend();
  await addGuild(t);
  fakeDiscord({ dmsOpen: false });
  const me = await signIn(t, { discordId: "100" });
  await save(t, "100");
  await leave(t);
  await settle(t);
  const recent = await me.as.query(api.notifications.recent, {});
  expect(recent).toHaveLength(1);
  expect(recent[0]).toMatchObject({ kind: "savedMessagesLeft", href: "/me/saved", fixed: false, read: false });
  await me.as.mutation(api.notifications.markRead, { id: recent[0]._id });
  expect(await me.as.query(api.notifications.unreadCount, {})).toBe(0);
});

test("it comes by DM unless they turned it off, and the settings card shows it on", async () => {
  const t = newBackend();
  await addGuild(t);
  const dms = fakeDiscord({ dmsOpen: true });
  const on = await signIn(t, { discordId: "100" });
  const off = await signIn(t, { discordId: "101" });
  await save(t, "100");
  await save(t, "101");
  await save(t, "102"); // never signed in: still told

  const card = await on.as.query(api.notifications.preferences, {});
  expect(card?.kinds.find((k) => k.kind === "savedMessagesLeft")).toMatchObject({ audience: "members", dm: true });
  await off.as.mutation(api.notifications.setDm, { kind: "savedMessagesLeft", on: false });
  expect((await off.as.query(api.notifications.preferences, {}))?.kinds.find((k) => k.kind === "savedMessagesLeft")?.dm).toBe(false);

  await leave(t);
  await settle(t);

  expect(dms.map((d) => d.to).sort()).toEqual(["100", "102"]);
  expect(dms[0].content).toContain("Otto was removed from Test Server.");
  expect(dms[0].content).toContain("(<https://otto.test/me/saved>)");
  // The one who turned DMs off still has the bell.
  expect(await rowsOf(t, "101")).toHaveLength(1);
});

test("a closed DM is remembered and the bell still has it", async () => {
  const t = newBackend();
  await addGuild(t);
  fakeDiscord({ dmsOpen: false });
  const me = await signIn(t, { discordId: "100" });
  await save(t, "100");
  await leave(t);
  await settle(t);
  expect(await rowsOf(t, "100")).toHaveLength(1);
  expect((await me.as.query(api.notifications.preferences, {}))?.dmsClosed).toBe(true);
});

test("one DM an hour: a second server's notice waits in the bell", async () => {
  const t = newBackend();
  await addGuild(t);
  await addGuild(t, "g2");
  const dms = fakeDiscord({ dmsOpen: true });
  await save(t, "100");
  await save(t, "100", "g2", "m-g2");
  await leave(t);
  await leave(t, "g2");
  await settle(t);
  expect(dms).toHaveLength(1);
  expect(await rowsOf(t, "100")).toHaveLength(2);
  expect(NOTICE_DM_GAP_MS).toBe(60 * 60 * 1000);
});

test("no DM goes out for a server that came back before it was sent", async () => {
  const t = newBackend();
  await addGuild(t);
  const dms = fakeDiscord({ dmsOpen: true });
  await save(t, "100");
  await leave(t);
  await rejoin(t);
  const send = () =>
    t.action(internal.notices.dmMember, { userId: "100", guildId: "g1", title: "Otto was removed from Test Server", href: "/me/saved" });
  await send();
  expect(dms).toEqual([]);
  // Still out, it goes.
  await leave(t);
  await send();
  expect(dms).toHaveLength(1);
});

test("removing Otto from the dashboard notifies too, once, even with the data deleted", async () => {
  const t = newBackend();
  await addGuild(t);
  fakeDiscord({ dmsOpen: false });
  await save(t, "100");
  await t.mutation(internal.guildData.afterRemove, { guildId: "g1", actorId: "42", source: "dashboard", deleteData: true });
  await leave(t); // Discord's own event after it
  await settle(t);
  expect(await rowsOf(t, "100")).toHaveLength(1);
  // The saved message itself is kept.
  expect(await t.run((ctx) => ctx.db.query("savedMessages").collect())).toHaveLength(1);
});

test("a server with many savers is told in batches, each person once", async () => {
  const t = newBackend();
  await addGuild(t);
  fakeDiscord({ dmsOpen: false });
  const people = NOTICE_USER_BATCH * 2 + 7;
  await t.run(async (ctx) => {
    for (let i = 0; i < people; i++) {
      // A few saves each: the lookup reads once per person, not per save.
      for (const n of [1, 2]) {
        await ctx.db.insert("savedMessages", {
          userId: `u${String(i).padStart(4, "0")}`,
          guildId: "g1",
          channelId: "c1",
          messageId: `m${i}-${n}`,
          authorId: "2000",
          authorName: "Sam",
          content: "x",
          attachments: 0,
          postedAt: 0,
          savedAt: 0,
        });
      }
    }
  });
  await leave(t);
  vi.advanceTimersByTime(NOTICE_LEFT_DELAY_MS + 1000);
  // The first batch is one run: exactly NOTICE_USER_BATCH people, and the rest are scheduled.
  await t.finishInProgressScheduledFunctions();
  const afterFirst = await t.run((ctx) => ctx.db.query("notifications").collect());
  expect(afterFirst).toHaveLength(NOTICE_USER_BATCH);

  await settle(t, 0);
  const all = await t.run((ctx) => ctx.db.query("notifications").collect());
  expect(all).toHaveLength(people);
  expect(new Set(all.map((r) => r.userId)).size).toBe(people);

  // Running it all again adds nothing.
  const leftAt = (await t.run((ctx) => ctx.db.query("guilds").first()))!.leftAt!;
  await t.mutation(internal.saved.notifyServerLeft, { guildId: "g1", leftAt });
  await settle(t, 0);
  expect(await t.run((ctx) => ctx.db.query("notifications").collect())).toHaveLength(people);
  expect(NOTICE_USER_MAX).toBeGreaterThan(people);
});

test("losing manager access doesn't take a member's saved-messages notice away", async () => {
  const t = newBackend();
  await addGuild(t);
  fakeDiscord({ dmsOpen: false });
  await save(t, "100");
  await t.run((ctx) =>
    ctx.db.insert("permissionCache", { guildId: "g1", discordId: "100", isMember: true, canManage: true, isAdmin: true, checkedAt: Date.now() }),
  );
  await leave(t);
  await settle(t);
  await t.mutation(internal.access.writePermission, { guildId: "g1", discordId: "100", isMember: true, canManage: false, isAdmin: false });
  expect(await rowsOf(t, "100")).toHaveLength(1);
});

test("the notice goes with the server's data when it's erased", async () => {
  const t = newBackend();
  await addGuild(t);
  fakeDiscord({ dmsOpen: false });
  await save(t, "100");
  await leave(t);
  await settle(t);
  expect(await countOf(t, "100")).toBe(1);
  await settle(t, 31 * DAY_MS);
  await t.mutation(internal.guildData.purgeLeft, {});
  await settle(t, 0);
  // The saved message stays; the server's notice is erased with it, and the bell's count follows.
  expect(await t.run((ctx) => ctx.db.query("savedMessages").collect())).toHaveLength(1);
  expect(await rowsOf(t, "100")).toEqual([]);
  expect(await countOf(t, "100")).toBe(0);
});
