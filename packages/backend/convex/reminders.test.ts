/**
 * Where reminders go, and private reminders: in a channel they only ping the
 * person, and the Show button reveals the note to them alone.
 */
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { api } from "./_generated/api";
import { HELD_MS } from "./reminders";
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
function remind(t: Backend, fields: { userId?: string; deliver?: "dm" | "channel" } = {}) {
  return t.mutation(api.reminders.create, {
    secret: SECRET,
    guildId: "g1",
    channelId: "c1",
    userId: fields.userId ?? "1000",
    when: "in 2 hours",
    what: "call the dentist",
    deliver: fields.deliver,
  });
}

/** Fake Discord. Returns every message Otto posted, by channel. */
function fakeDiscord({ dmsOpen }: { dmsOpen: boolean }) {
  const posts: { channelId: string; body: any }[] = [];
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

async function setPrefs(t: Backend, fields: { reminderDeliver?: "dm" | "channel"; privateReminders?: boolean }) {
  const { as } = await signIn(t);
  await as.mutation(api.member.updateSettings, fields);
  return as;
}

// ------------------------------------------------------------ where they go

test("reminders go by DM when nobody says otherwise", async () => {
  const t = newBackend();
  await addGuild(t);
  expect((await remind(t)).deliver).toBe("dm");
  expect(await t.query(api.reminders.preferences, { secret: SECRET, userId: "1000" })).toEqual({ deliver: "dm" });
});

test("a member's default from the dashboard is used when they don't say", async () => {
  const t = newBackend();
  await addGuild(t);
  await setPrefs(t, { reminderDeliver: "channel" });
  expect((await remind(t)).deliver).toBe("channel");
  expect(await t.query(api.reminders.preferences, { secret: SECRET, userId: "1000" })).toEqual({ deliver: "channel" });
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

test("a private reminder can be opened for a week, then it's deleted", async () => {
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
    /more than a week old/,
  );
  expect(await t.run((ctx) => ctx.db.query("heldReminders").collect())).toEqual([]);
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
