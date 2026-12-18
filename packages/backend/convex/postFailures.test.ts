/**
 * Post problems: recording a refused post once per server, feature and
 * channel, clearing it when a post works again, pruning old ones, and what
 * managers see.
 */
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { api, internal } from "./_generated/api";
import { DiscordApiError } from "./lib/discord";
import { postProblemReason } from "./lib/postFailures";
import {
  allowOttoText,
  cantPostInText,
  channelNeedsText,
  describePostProblem,
  missingPostPermissions,
} from "./lib/postProblems";
import { POST_FAILURE_TTL_MS, RECHECK_MS } from "./postFailures";
import { addGuild, newBackend } from "./test.setup";

const SECRET = "test-bot-secret";
const HOUR = 60 * 60 * 1000;
const DAY = 24 * HOUR;
/** Otto's user id is the first part of its token. */
const BOT_ID = "999";

beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(new Date("2026-12-17T15:00:00Z"));
  vi.stubEnv("BOT_SECRET", SECRET);
  vi.stubEnv("DISCORD_BOT_TOKEN", `${btoa(BOT_ID)}.x.y`);
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

type Backend = ReturnType<typeof newBackend>;

const manager = { secret: SECRET, userId: "42", isAdmin: true, roleIds: [] };
const where = { guildId: "g1", feature: "liveAlerts" as const, channelId: "c1" };

function rows(t: Backend) {
  return t.run((ctx) => ctx.db.query("postFailures").collect());
}

async function addAlert(t: Backend, channelId: string) {
  await t.run(async (ctx) => {
    const sourceId = await ctx.db.insert("streamSources", {
      platform: "twitch",
      externalId: "s1",
      login: "streamer",
      displayName: "Streamer",
      isLive: false,
      eventSubIds: [],
    } as never);
    await ctx.db.insert("streamSubscriptions", { guildId: "g1", sourceId, channelId, addedBy: "42", createdAt: 0 });
  });
}

/** A 🔨 Bans tracker that announces in `channelId`. */
async function addTracker(t: Backend, channelId: string) {
  return await t.run((ctx) =>
    ctx.db.insert("trackers", {
      guildId: "g1",
      key: "bans",
      name: "Bans",
      kind: "reaction",
      emoji: "🔨",
      emojiDisplay: "🔨",
      access: "everyone",
      roleIds: [],
      allowSelf: false,
      enabled: true,
      createdAt: 0,
      announce: { channelId, template: "{target}", ping: false },
    }),
  );
}

const VIEW = 1n << 10n;
const SEND = 1n << 11n;
const EMBED = 1n << 14n;

/**
 * Fake Discord: posting in a channel listed in `refuse` fails with that error
 * code; everything else posts. Otto has View Channel, Send Messages and Embed
 * Links server-wide, and `denied` is taken away from it on each channel.
 */
function fakeDiscord(opts: { refuse: Record<string, number>; denied?: bigint; dmsOpen?: boolean }) {
  const posts: string[] = [];
  const json = (data: unknown) =>
    new Response(JSON.stringify(data), { status: 200, headers: { "Content-Type": "application/json" } });
  const fetchMock = vi.fn(async (url: string, init: RequestInit = {}) => {
    const path = url.replace("https://discord.com/api/v10", "");
    if (path === "/users/@me/channels") {
      return opts.dmsOpen ? json({ id: "dm-channel" }) : new Response("Cannot send messages to this user", { status: 403 });
    }
    const post = /^\/channels\/([^/]+)\/messages$/.exec(path);
    if (post && init.method === "POST") {
      const code = opts.refuse[post[1]];
      if (code) {
        const status = code === 10003 ? 404 : 403;
        return new Response(JSON.stringify({ message: "nope", code }), { status });
      }
      posts.push(post[1]);
      return json({ id: `m${posts.length}` });
    }
    const channel = /^\/channels\/([^/]+)$/.exec(path);
    if (channel) {
      return json({
        id: channel[1],
        guild_id: "g1",
        type: 0,
        parent_id: null,
        position: 0,
        permission_overwrites: [{ id: "g1", type: 0, allow: "0", deny: String(opts.denied ?? 0n) }],
      });
    }
    if (path === "/guilds/g1") {
      return json({ id: "g1", name: "Test", icon: null, owner_id: "1", roles: [{ id: "g1", name: "@everyone", color: 0, position: 0, permissions: String(VIEW | SEND | EMBED), managed: false }] });
    }
    if (path === `/guilds/g1/members/${BOT_ID}`) return json({ roles: [] });
    return new Response("not faked", { status: 500 });
  });
  vi.stubGlobal("fetch", fetchMock);
  return { posts, fetchMock };
}

// ------------------------------------------------------------ recording

test("a channel that keeps failing stays one row and counts up", async () => {
  const t = newBackend();
  await addGuild(t);
  const first = await t.mutation(internal.postFailures.record, { ...where, reason: "missingPermissions" });
  vi.advanceTimersByTime(10 * 60 * 1000);
  await t.mutation(internal.postFailures.setMissing, { ...where, missing: ["Send Messages"] });
  const second = await t.mutation(internal.postFailures.record, { ...where, reason: "missingPermissions" });
  vi.advanceTimersByTime(10 * 60 * 1000);
  await t.mutation(internal.postFailures.record, { ...where, reason: "missingPermissions" });

  // A new problem gets checked; a repeat within the hour doesn't.
  expect(first).toEqual({ check: true });
  expect(second).toEqual({ check: false });
  const all = await rows(t);
  expect(all).toHaveLength(1);
  expect(all[0]).toMatchObject({
    count: 3,
    missing: ["Send Messages"],
    firstSeen: Date.parse("2026-12-17T15:00:00Z"),
    lastSeen: Date.parse("2026-12-17T15:20:00Z"),
  });
});

test("other features and channels get their own rows", async () => {
  const t = newBackend();
  await addGuild(t);
  await t.mutation(internal.postFailures.record, { ...where, reason: "missingPermissions" });
  await t.mutation(internal.postFailures.record, { ...where, channelId: "c2", reason: "missingPermissions" });
  await t.mutation(internal.postFailures.record, { ...where, feature: "summaries", reason: "missingPermissions" });
  expect(await rows(t)).toHaveLength(3);
});

test("missing permissions are checked again after an hour, or when the reason changes", async () => {
  const t = newBackend();
  await addGuild(t);
  await t.mutation(internal.postFailures.record, { ...where, reason: "missingPermissions" });
  await t.mutation(internal.postFailures.setMissing, { ...where, missing: ["Embed Links"] });

  vi.advanceTimersByTime(RECHECK_MS + 1000);
  expect(await t.mutation(internal.postFailures.record, { ...where, reason: "missingPermissions" })).toEqual({ check: true });

  await t.mutation(internal.postFailures.setMissing, { ...where, missing: ["Embed Links"] });
  expect(await t.mutation(internal.postFailures.record, { ...where, reason: "missingAccess" })).toEqual({ check: true });
  expect((await rows(t))[0].missing).toBeUndefined();
});

test("a deleted channel isn't checked for permissions", async () => {
  const t = newBackend();
  await addGuild(t);
  expect(await t.mutation(internal.postFailures.record, { ...where, reason: "unknownChannel" })).toEqual({ check: false });
});

test("nothing is recorded for a server Otto has left", async () => {
  const t = newBackend();
  await addGuild(t);
  await t.run(async (ctx) => {
    const guild = await ctx.db.query("guilds").first();
    await ctx.db.patch(guild!._id, { active: false });
  });
  await t.mutation(internal.postFailures.record, { ...where, reason: "missingPermissions" });
  expect(await rows(t)).toHaveLength(0);
});

// ------------------------------------------------------------ clearing and pruning

test("a post that works clears only its own row", async () => {
  const t = newBackend();
  await addGuild(t);
  await t.mutation(internal.postFailures.record, { ...where, reason: "missingPermissions" });
  await t.mutation(internal.postFailures.record, { ...where, channelId: "c2", reason: "missingPermissions" });
  await t.mutation(internal.postFailures.clear, where);
  expect((await rows(t)).map((r) => r.channelId)).toEqual(["c2"]);
});

test("problems are pruned a week after the last failure", async () => {
  const t = newBackend();
  await addGuild(t);
  await t.mutation(internal.postFailures.record, { ...where, reason: "missingPermissions" });
  vi.advanceTimersByTime(3 * DAY);
  await t.mutation(internal.postFailures.record, { ...where, channelId: "c2", reason: "missingPermissions" });

  vi.advanceTimersByTime(POST_FAILURE_TTL_MS - 3 * DAY + 1);
  await t.mutation(internal.postFailures.prune, {});
  expect((await rows(t)).map((r) => r.channelId)).toEqual(["c2"]);
});

// ------------------------------------------------------------ what managers see

test("managers see problems in channels still in use, with where to fix them", async () => {
  const t = newBackend();
  await addGuild(t);
  await addAlert(t, "c1");
  await t.mutation(internal.postFailures.record, { ...where, reason: "missingPermissions" });
  // c2 isn't used by any live alert any more: not a problem now.
  await t.mutation(internal.postFailures.record, { ...where, channelId: "c2", reason: "missingPermissions" });
  // c3 isn't a summary's channel.
  await t.mutation(internal.postFailures.record, { ...where, feature: "summaries", channelId: "c3", reason: "missingAccess" });

  const all = await t.query(api.postFailures.list, { guildId: "g1", bot: manager });
  expect(all.map((p) => [p.feature, p.channelId, p.fix])).toEqual([
    ["liveAlerts", "c1", { path: "streams", label: "Live alerts" }],
  ]);
  expect(all[0].needs).toEqual(["View Channel", "Send Messages", "Embed Links"]);

  const alerts = await t.query(api.postFailures.list, { guildId: "g1", feature: "liveAlerts", bot: manager });
  expect(alerts.map((p) => p.channelId)).toEqual(["c1"]);
});

test("an announcement problem links to the tracker that posts there", async () => {
  const t = newBackend();
  await addGuild(t);
  await addTracker(t, "c9");
  await t.mutation(internal.postFailures.record, { guildId: "g1", feature: "announcements", channelId: "c9", reason: "missingPermissions" });
  const [problem] = await t.query(api.postFailures.list, { guildId: "g1", bot: manager });
  expect(problem.fix).toEqual({ path: "trackers/bans", label: "Bans", tracker: { name: "Bans", emojiDisplay: "🔨" } });
});

test("members who aren't managers can't see problems", async () => {
  const t = newBackend();
  await addGuild(t);
  await expect(
    t.query(api.postFailures.list, { guildId: "g1", bot: { ...manager, isAdmin: false } }),
  ).rejects.toThrow(/don't have permission/);
});

// ------------------------------------------------------------ from a real post

test("an announcement the channel refuses is recorded with what Otto is missing, then cleared when one posts", async () => {
  const t = newBackend();
  await addGuild(t);
  const trackerId = await addTracker(t, "c1");
  const announce = () =>
    t.action(internal.announcements.send, {
      trackerId,
      guildId: "g1",
      channelId: "c2",
      messageId: "m0",
      reactorId: "1001",
      targetId: "1000",
    });

  // Embed Links is denied in #c1.
  const refused = fakeDiscord({ refuse: { c1: 50013 }, denied: EMBED });
  vi.spyOn(console, "error").mockImplementation(() => {});
  await announce();
  expect(refused.posts).toEqual([]);
  expect(await rows(t)).toMatchObject([
    { feature: "announcements", channelId: "c1", reason: "missingPermissions", missing: ["Embed Links"], count: 1 },
  ]);

  // Fixed: the next one posts and the problem goes away.
  const fixed = fakeDiscord({ refuse: {} });
  await announce();
  expect(fixed.posts).toEqual(["c1"]);
  expect(await rows(t)).toHaveLength(0);
});

test("a post that works in a healthy channel writes nothing", async () => {
  const t = newBackend();
  await addGuild(t);
  const trackerId = await addTracker(t, "c1");
  const { posts } = fakeDiscord({ refuse: {} });
  const spy = vi.spyOn(console, "warn");
  await t.action(internal.announcements.send, {
    trackerId,
    guildId: "g1",
    channelId: "c2",
    messageId: "m0",
    reactorId: "1001",
    targetId: "1000",
  });
  expect(posts).toEqual(["c1"]);
  expect(await rows(t)).toHaveLength(0);
  expect(spy).not.toHaveBeenCalled();
});

test("a reminder the channel refuses isn't a manager's problem: it goes by DM and nothing is recorded", async () => {
  const t = newBackend();
  await addGuild(t);
  const { posts } = fakeDiscord({ refuse: { c1: 50013 }, denied: SEND, dmsOpen: true });
  await t.mutation(api.reminders.create, {
    secret: SECRET,
    guildId: "g1",
    channelId: "c1",
    userId: "1000",
    when: "in 2 hours",
    what: "stretch",
    deliver: "channel",
  });
  vi.advanceTimersByTime(2 * HOUR + 1000);
  await t.finishInProgressScheduledFunctions();
  expect(posts).toEqual(["dm-channel"]);
  expect(await rows(t)).toHaveLength(0);
});

// ------------------------------------------------------------ helpers

test("only Discord's refusals count as post problems", () => {
  const error = (status: number, code?: number) =>
    new DiscordApiError(status, JSON.stringify(code === undefined ? { message: "x" } : { message: "x", code }), "/p");
  expect(postProblemReason(error(403, 50001))).toBe("missingAccess");
  expect(postProblemReason(error(403, 50013))).toBe("missingPermissions");
  expect(postProblemReason(error(404, 10003))).toBe("unknownChannel");
  expect(postProblemReason(error(403))).toBe("missingPermissions");
  expect(postProblemReason(error(500))).toBeNull();
  expect(postProblemReason(error(400, 50035))).toBeNull();
  expect(postProblemReason(new Error("network"))).toBeNull();
});

test("one helper words every channel refusal", () => {
  expect(allowOttoText(["Send Messages"])).toBe(
    "Open the channel's settings, go to Permissions, and allow Otto's role to Send Messages.",
  );
  expect(allowOttoText(["View Channel", "Read Message History"], "this channel")).toBe(
    "Open this channel's settings, go to Permissions, and allow Otto's role to View Channel and Read Message History.",
  );
  expect(cantPostInText("<#1>", ["Embed Links"])).toBe(
    "Otto can't post in <#1>. Open <#1>'s settings, go to Permissions, and allow Otto's role to Embed Links.",
  );
  expect(channelNeedsText("liveAlerts")).toBe(
    "Otto needs View Channel, Send Messages and Embed Links in the channel. If a post is refused, open the channel's settings, go to Permissions, and allow Otto's role.",
  );
});

test("missing post permissions come from the channel's bitfield", () => {
  const view = BigInt(1) << BigInt(10);
  const send = BigInt(1) << BigInt(11);
  const embed = BigInt(1) << BigInt(14);
  expect(missingPostPermissions(view | send | embed)).toEqual([]);
  expect(missingPostPermissions(view | send)).toEqual(["Embed Links"]);
  expect(missingPostPermissions(view)).toEqual(["Send Messages", "Embed Links"]);
  expect(missingPostPermissions(BigInt(0))).toEqual(["View Channel", "Send Messages", "Embed Links"]);
});

test("problems read as plain sentences that say how to fix the channel", () => {
  expect(
    describePostProblem({ feature: "liveAlerts", reason: "missingPermissions", missing: ["Send Messages", "Embed Links"] }, "#live"),
  ).toBe(
    "Otto can't post live alerts in #live. Open #live's settings, go to Permissions, and allow Otto's role to Send Messages and Embed Links.",
  );
  expect(describePostProblem({ feature: "announcements", reason: "missingAccess", missing: [] }, "#kudos")).toBe(
    "Otto can't post tracker announcements in #kudos. Open #kudos's settings, go to Permissions, and allow Otto's role to View Channel, Send Messages and Embed Links.",
  );
  expect(describePostProblem({ feature: "summaries", reason: "unknownChannel", missing: [] }, "#unknown channel")).toBe(
    "Otto can't post scheduled summaries: a channel it posts in was deleted. Pick another one.",
  );
});
