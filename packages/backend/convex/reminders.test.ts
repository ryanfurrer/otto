/**
 * Where reminders go, and private reminders: in a channel they only ping the
 * person, and the Show button reveals the note to them alone.
 */
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { api } from "./_generated/api";
import { HELD_MS, hidesNote } from "./reminders";
import { addGuild, newBackend, signIn } from "./test.setup";

const SECRET = "test-bot-secret";
const HOUR = 60 * 60 * 1000;

beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(new Date("2026-12-16T15:00:00Z"));
  vi.stubEnv("BOT_SECRET", SECRET);
  vi.stubEnv("DISCORD_BOT_TOKEN", "test-token");
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

type Backend = ReturnType<typeof newBackend>;

/** Set a reminder through the bot, as /remind does. */
function remind(
  t: Backend,
  fields: { userId?: string; deliver?: "dm" | "channel"; confirm?: "me" | "everyone" } = {},
) {
  return t.mutation(api.reminders.create, {
    secret: SECRET,
    guildId: "g1",
    channelId: "c1",
    userId: fields.userId ?? "1000",
    when: "in 2 hours",
    what: "call the dentist",
    deliver: fields.deliver,
    confirm: fields.confirm,
  });
}

/** Fake Discord. Returns every message Otto posted, by channel, and the ones it deleted. */
function fakeDiscord({ dmsOpen }: { dmsOpen: boolean }) {
  const posts: { channelId: string; body: any }[] & { deleted?: string[] } = [];
  const deleted: string[] = [];
  posts.deleted = deleted;
  const json = (data: unknown) =>
    new Response(JSON.stringify(data), { status: 200, headers: { "Content-Type": "application/json" } });
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: string, init: RequestInit = {}) => {
      const path = url.replace("https://discord.com/api/v10", "");
      if (path === "/users/@me/channels") {
        return dmsOpen ? json({ id: "dm-channel" }) : new Response("Cannot send messages to this user", { status: 403 });
      }
      const channel = /^\/channels\/([^/]+)\/messages$/.exec(path);
      if (channel && init.method === "POST") {
        posts.push({ channelId: channel[1], body: JSON.parse(String(init.body)) });
        return json({ id: `m${posts.length}` });
      }
      const message = /^\/channels\/([^/]+)\/messages\/([^/]+)$/.exec(path);
      if (message && init.method === "DELETE") {
        deleted.push(`${message[1]}/${message[2]}`);
        return new Response(null, { status: 204 });
      }
      return new Response("not faked", { status: 500 });
    }),
  );
  return posts;
}

/** Let the reminder go off. */
async function goOff(t: Backend) {
  vi.advanceTimersByTime(2 * HOUR + 1000);
  await t.finishInProgressScheduledFunctions();
}

async function setPrefs(
  t: Backend,
  fields: { reminderDeliver?: "dm" | "channel"; reminderConfirm?: "me" | "everyone"; privateReminders?: boolean },
) {
  const { as } = await signIn(t);
  await as.mutation(api.member.updateSettings, fields);
  return as;
}

// ------------------------------------------------------------ where they go

test("reminders go by DM when nobody says otherwise", async () => {
  const t = newBackend();
  await addGuild(t);
  expect((await remind(t)).deliver).toBe("dm");
  expect(await t.query(api.reminders.preferences, { secret: SECRET, userId: "1000" })).toEqual({ deliver: "dm", confirm: "me", private: false });
});

test("a member's default from the dashboard is used when they don't say", async () => {
  const t = newBackend();
  await addGuild(t);
  await setPrefs(t, { reminderDeliver: "channel" });
  expect((await remind(t)).deliver).toBe("channel");
  expect(await t.query(api.reminders.preferences, { secret: SECRET, userId: "1000" })).toMatchObject({ deliver: "channel" });
});

test("picking where in Discord beats the default", async () => {
  const t = newBackend();
  await addGuild(t);
  await setPrefs(t, { reminderDeliver: "channel" });
  expect((await remind(t, { deliver: "dm" })).deliver).toBe("dm");
});

test("settings start at by DM and not private", async () => {
  const t = newBackend();
  const { as } = await signIn(t);
  expect(await as.query(api.member.settings, {})).toMatchObject({ reminderDeliver: "dm", privateReminders: false });
  await as.mutation(api.member.updateSettings, { privateReminders: true });
  expect(await as.query(api.member.settings, {})).toMatchObject({ reminderDeliver: "dm", privateReminders: true });
});

// ------------------------------------------------------------ going off

test("a DM reminder is sent by DM", async () => {
  const t = newBackend();
  await addGuild(t);
  const posts = fakeDiscord({ dmsOpen: true });
  await remind(t);
  await goOff(t);
  expect(posts).toHaveLength(1);
  expect(posts[0].channelId).toBe("dm-channel");
  expect(posts[0].body.content).toContain("call the dentist");
});

test("with DMs closed, a reminder falls back to the channel with its note, as before", async () => {
  const t = newBackend();
  await addGuild(t);
  const posts = fakeDiscord({ dmsOpen: false });
  await remind(t);
  await goOff(t);
  expect(posts).toHaveLength(1);
  expect(posts[0].channelId).toBe("c1");
  expect(posts[0].body.content).toContain("call the dentist");
});

test("a private reminder that falls back to the channel only pings, with a Show button", async () => {
  const t = newBackend();
  await addGuild(t);
  await setPrefs(t, { privateReminders: true });
  const posts = fakeDiscord({ dmsOpen: false });
  await remind(t);
  await goOff(t);

  expect(posts).toHaveLength(1);
  const { channelId, body } = posts[0];
  expect(channelId).toBe("c1");
  expect(JSON.stringify(body)).not.toContain("dentist");
  expect(body.content).toContain("<@1000> You have a reminder.");
  expect(body.allowed_mentions).toEqual({ users: ["1000"] });

  const button = body.components[0].components[0];
  expect(button.label).toBe("Show reminder");
  const heldId = button.custom_id.replace("reminder:show:", "");
  const shown = await t.query(api.reminders.showHeld, { secret: SECRET, userId: "1000", id: heldId });
  expect(shown.what).toBe("call the dentist");
});

test("a private channel reminder also only pings", async () => {
  const t = newBackend();
  await addGuild(t);
  await setPrefs(t, { privateReminders: true });
  const posts = fakeDiscord({ dmsOpen: true });
  await remind(t, { deliver: "channel" });
  await goOff(t);
  expect(posts).toHaveLength(1);
  expect(posts[0].channelId).toBe("c1");
  expect(JSON.stringify(posts[0].body)).not.toContain("dentist");
});

test("a private DM reminder still goes by DM, note and all", async () => {
  const t = newBackend();
  await addGuild(t);
  await setPrefs(t, { privateReminders: true });
  const posts = fakeDiscord({ dmsOpen: true });
  await remind(t);
  await goOff(t);
  expect(posts).toHaveLength(1);
  expect(posts[0].channelId).toBe("dm-channel");
  expect(posts[0].body.content).toContain("call the dentist");
});

test("only the person a private reminder is for can open it", async () => {
  const t = newBackend();
  await addGuild(t);
  await setPrefs(t, { privateReminders: true });
  const posts = fakeDiscord({ dmsOpen: false });
  await remind(t);
  await goOff(t);
  const heldId = posts[0].body.components[0].components[0].custom_id.replace("reminder:show:", "");
  await expect(t.query(api.reminders.showHeld, { secret: SECRET, userId: "2000", id: heldId })).rejects.toThrow(
    /only the person it's for/,
  );
});

test("a private reminder can be opened for 3 days, then it and its ping are deleted", async () => {
  const t = newBackend();
  await addGuild(t);
  await setPrefs(t, { privateReminders: true });
  const posts = fakeDiscord({ dmsOpen: false });
  await remind(t);
  await goOff(t);
  const heldId = posts[0].body.components[0].components[0].custom_id.replace("reminder:show:", "");

  vi.advanceTimersByTime(HELD_MS - HOUR);
  await t.finishInProgressScheduledFunctions();
  await expect(t.query(api.reminders.showHeld, { secret: SECRET, userId: "1000", id: heldId })).resolves.toBeTruthy();

  vi.advanceTimersByTime(2 * HOUR);
  await t.finishInProgressScheduledFunctions();
  await expect(t.query(api.reminders.showHeld, { secret: SECRET, userId: "1000", id: heldId })).rejects.toThrow(
    /more than 3 days old/,
  );
  expect(await t.run((ctx) => ctx.db.query("heldReminders").collect())).toEqual([]);
  expect(posts.deleted).toEqual(["c1/m1"]);
});

test("if the private ping can't be posted, nothing is kept", async () => {
  const t = newBackend();
  await addGuild(t);
  await setPrefs(t, { privateReminders: true });
  vi.stubGlobal(
    "fetch",
    vi.fn(async () => new Response("Missing Access", { status: 403 })),
  );
  await remind(t);
  await goOff(t);
  expect(await t.run((ctx) => ctx.db.query("heldReminders").collect())).toEqual([]);
  expect(await t.run((ctx) => ctx.db.query("reminders").collect())).toEqual([]);
});

// ------------------------------------------------------------ who sees Otto's reply

test("Otto's reply is just for them unless they say otherwise", async () => {
  const t = newBackend();
  await addGuild(t);
  expect((await remind(t)).confirm).toBe("me");
  expect((await remind(t, { confirm: "everyone" })).confirm).toBe("everyone");
});

test("the dashboard can make Otto's reply public by default, and picking in Discord still wins", async () => {
  const t = newBackend();
  await addGuild(t);
  const as = await setPrefs(t, { reminderConfirm: "everyone" });
  expect(await as.query(api.member.settings, {})).toMatchObject({ reminderConfirm: "everyone" });
  expect((await remind(t)).confirm).toBe("everyone");
  expect((await remind(t, { confirm: "me" })).confirm).toBe("me");
});

test("the note is hidden only when they hide it and Otto's reply was just for them", () => {
  expect(hidesNote(true, "me")).toBe(true);
  expect(hidesNote(true, "everyone")).toBe(false);
  expect(hidesNote(false, "me")).toBe(false);
  expect(hidesNote(false, "everyone")).toBe(false);
  // Reminders set before Otto kept who saw the reply.
  expect(hidesNote(true, undefined)).toBe(true);
});

test("a reply for everyone means the note shows when it goes off, even with Hide the note on", async () => {
  const t = newBackend();
  await addGuild(t);
  await setPrefs(t, { privateReminders: true });
  const posts = fakeDiscord({ dmsOpen: true });
  await remind(t, { deliver: "channel", confirm: "everyone" });
  await goOff(t);
  expect(posts).toHaveLength(1);
  expect(posts[0].channelId).toBe("c1");
  expect(posts[0].body.content).toContain("call the dentist");
  expect(await t.run((ctx) => ctx.db.query("heldReminders").collect())).toEqual([]);
});

test("a reply for everyone by default shows the note too, and picking only me hides it again", async () => {
  const t = newBackend();
  await addGuild(t);
  const as = await setPrefs(t, { privateReminders: true, reminderConfirm: "everyone" });
  // The saved hide setting is kept, just not used while the reply is for everyone.
  expect(await as.query(api.member.settings, {})).toMatchObject({ privateReminders: true, reminderConfirm: "everyone" });
  const posts = fakeDiscord({ dmsOpen: true });
  await remind(t, { deliver: "channel" });
  await goOff(t);
  expect(posts[0].body.content).toContain("call the dentist");

  await remind(t, { deliver: "channel", confirm: "me" });
  await goOff(t);
  expect(posts).toHaveLength(2);
  expect(JSON.stringify(posts[1].body)).not.toContain("dentist");
});

test("a reply for everyone that falls back to the channel shows the note", async () => {
  const t = newBackend();
  await addGuild(t);
  await setPrefs(t, { privateReminders: true });
  const posts = fakeDiscord({ dmsOpen: false });
  await remind(t, { confirm: "everyone" });
  await goOff(t);
  expect(posts).toHaveLength(1);
  expect(posts[0].channelId).toBe("c1");
  expect(posts[0].body.content).toContain("call the dentist");
});

test("a reminder set before Otto kept who saw the reply still hides its note", async () => {
  const t = newBackend();
  await addGuild(t);
  await setPrefs(t, { privateReminders: true, reminderConfirm: "everyone" });
  const posts = fakeDiscord({ dmsOpen: true });
  const { id } = await remind(t, { deliver: "channel" });
  await t.run((ctx) => ctx.db.patch(id, { confirm: undefined }));
  await goOff(t);
  expect(JSON.stringify(posts[0].body)).not.toContain("dentist");
});

// ------------------------------------------------------------ /remind settings

test("people without a dashboard account can set reminder settings in Discord", async () => {
  const t = newBackend();
  await addGuild(t);
  const saved = await t.mutation(api.reminders.updatePreferences, {
    secret: SECRET,
    userId: "1000",
    deliver: "channel",
    private: true,
  });
  expect(saved).toEqual({ deliver: "channel", confirm: "me", private: true });
  expect((await remind(t)).deliver).toBe("channel");
});

test("the dashboard and /remind settings share the same settings", async () => {
  const t = newBackend();
  await addGuild(t);
  await t.mutation(api.reminders.updatePreferences, { secret: SECRET, userId: "1000", confirm: "everyone" });
  const as = await setPrefs(t, { privateReminders: true });
  expect(await as.query(api.member.settings, {})).toMatchObject({
    reminderDeliver: "dm",
    reminderConfirm: "everyone",
    privateReminders: true,
  });
  expect(await t.query(api.reminders.preferences, { secret: SECRET, userId: "1000" })).toEqual({
    deliver: "dm",
    confirm: "everyone",
    private: true,
  });
});

test("settings saved on an account before this change still count", async () => {
  const t = newBackend();
  await addGuild(t);
  const { userId } = await signIn(t);
  await t.run((ctx) => ctx.db.patch(userId, { reminderDeliver: "channel", privateReminders: true }));
  expect(await t.query(api.reminders.preferences, { secret: SECRET, userId: "1000" })).toEqual({
    deliver: "channel",
    confirm: "me",
    private: true,
  });
  // Changing one keeps the others.
  await t.mutation(api.reminders.updatePreferences, { secret: SECRET, userId: "1000", confirm: "everyone" });
  expect(await t.query(api.reminders.preferences, { secret: SECRET, userId: "1000" })).toEqual({
    deliver: "channel",
    confirm: "everyone",
    private: true,
  });
});
