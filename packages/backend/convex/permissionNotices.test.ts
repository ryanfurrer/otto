/**
 * What Otto's role is missing: the bot reports its permissions, and managers
 * see the missing ones their server needs.
 */
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { api } from "./_generated/api";
import { INVITE_PERMISSIONS, OTTO_PERMISSIONS } from "./lib/permissions";
import { addGuild, newBackend } from "./test.setup";

const SECRET = "test-bot-secret";
beforeEach(() => vi.stubEnv("BOT_SECRET", SECRET));
afterEach(() => vi.unstubAllEnvs());

const manager = { secret: SECRET, userId: "42", isAdmin: true, roleIds: [] as string[] };
const member = { secret: SECRET, userId: "43", isAdmin: false, roleIds: ["role-other"] };

/** Everything except the named permissions, as the bot would report it. */
const without = (...keys: string[]) =>
  OTTO_PERMISSIONS.filter((p) => !keys.includes(p.key))
    .reduce((sum, p) => sum | p.bit, BigInt(0))
    .toString();

type Backend = ReturnType<typeof newBackend>;
const report = (t: Backend, guildId: string, permissions: string) =>
  t.mutation(api.guilds.reportBotPermissions, { secret: SECRET, guildId, permissions });
const notices = async (t: Backend, guildId: string, context?: "askOtto") =>
  (await t.query(api.guilds.permissionNotices, { guildId, bot: manager, context })).map((n) => n.key);

test("the bot's report is stored on the server", async () => {
  const t = newBackend();
  const guildId = await addGuild(t);
  await report(t, guildId, "309238909952");
  const guild = await t.run((ctx) => ctx.db.query("guilds").first());
  expect(guild?.botPermissions).toBe("309238909952");
  await report(t, guildId, "216064");
  expect((await t.run((ctx) => ctx.db.query("guilds").first()))?.botPermissions).toBe("216064");
});

test("reporting needs the bot secret", async () => {
  const t = newBackend();
  const guildId = await addGuild(t);
  await expect(
    t.mutation(api.guilds.reportBotPermissions, { secret: "guess", guildId, permissions: "8" }),
  ).rejects.toThrow(/Invalid bot secret/);
  expect((await t.run((ctx) => ctx.db.query("guilds").first()))?.botPermissions).toBeUndefined();
});

test("a report that isn't a number is refused", async () => {
  const t = newBackend();
  const guildId = await addGuild(t);
  await expect(report(t, guildId, "lots")).rejects.toThrow(/number/);
});

test("a report for a server Otto doesn't know does nothing", async () => {
  const t = newBackend();
  await expect(report(t, "nope", "8")).resolves.toBeNull();
});

test("nothing is shown until the bot has reported", async () => {
  const t = newBackend();
  const guildId = await addGuild(t);
  expect(await notices(t, guildId)).toEqual([]);
  expect(await notices(t, guildId, "askOtto")).toEqual([]);
});

test("nothing is shown when Otto has every permission or Administrator", async () => {
  const t = newBackend();
  const guildId = await addGuild(t);
  await report(t, guildId, INVITE_PERMISSIONS.toString());
  expect(await notices(t, guildId, "askOtto")).toEqual([]);
  await report(t, guildId, "8");
  expect(await notices(t, guildId, "askOtto")).toEqual([]);
});

test("a missing basic permission is always shown, with what it's for", async () => {
  const t = newBackend();
  const guildId = await addGuild(t);
  await report(t, guildId, without("embedLinks"));
  expect(await t.query(api.guilds.permissionNotices, { guildId, bot: manager })).toEqual([
    { key: "embedLinks", label: "Embed Links", feature: "live alerts and summaries" },
  ]);
});

test("permissions for features the server doesn't use are hidden", async () => {
  const t = newBackend();
  const guildId = await addGuild(t);
  // The first invite: no reactions, messages, or threads.
  await report(t, guildId, "216064");
  expect(await notices(t, guildId)).toEqual([]);
});

test("thread permissions show once the server has an Ask Otto conversation", async () => {
  const t = newBackend();
  const guildId = await addGuild(t);
  await report(t, guildId, without("createPublicThreads", "sendMessagesInThreads"));
  expect(await notices(t, guildId)).toEqual([]);
  await t.run((ctx) =>
    ctx.db.insert("agentConversations", {
      guildId,
      userId: "42",
      source: "dashboard",
      status: "closed",
      messages: [],
      questions: 0,
      createdAt: 1,
      updatedAt: 1,
    }),
  );
  expect(await notices(t, guildId)).toEqual(["createPublicThreads", "sendMessagesInThreads"]);
});

test("thread permissions show once AI answers are on", async () => {
  const t = newBackend();
  const guildId = await addGuild(t);
  await report(t, guildId, without("sendMessagesInThreads"));
  await t.run(async (ctx) => {
    const guild = await ctx.db.query("guilds").first();
    await ctx.db.patch(guild!._id, { aiAnswers: true });
  });
  expect(await notices(t, guildId)).toEqual(["sendMessagesInThreads"]);
});

test("the Ask Otto page shows thread permissions regardless", async () => {
  const t = newBackend();
  const guildId = await addGuild(t);
  await report(t, guildId, "216064");
  expect(await notices(t, guildId)).toEqual([]);
  expect(await notices(t, guildId, "askOtto")).toEqual(["createPublicThreads", "sendMessagesInThreads"]);
});

test("Mention Everyone shows once the server has a live alert", async () => {
  const t = newBackend();
  const guildId = await addGuild(t);
  await report(t, guildId, without("mentionEveryone"));
  expect(await notices(t, guildId)).toEqual([]);
  await t.run(async (ctx) => {
    const sourceId = await ctx.db.insert("streamSources", {
      platform: "twitch",
      externalId: "1",
      login: "streamer",
      displayName: "Streamer",
      isLive: false,
      eventSubIds: [],
    });
    await ctx.db.insert("streamSubscriptions", { guildId, sourceId, channelId: "c1", addedBy: "42", createdAt: 1 });
  });
  expect(await notices(t, guildId)).toEqual(["mentionEveryone"]);
});

test("another server's alerts and conversations don't count", async () => {
  const t = newBackend();
  const guildId = await addGuild(t);
  await addGuild(t, "g2");
  await report(t, guildId, "216064");
  await t.run((ctx) =>
    ctx.db.insert("agentConversations", {
      guildId: "g2",
      userId: "42",
      source: "dashboard",
      status: "closed",
      messages: [],
      questions: 0,
      createdAt: 1,
      updatedAt: 1,
    }),
  );
  expect(await notices(t, guildId)).toEqual([]);
});

test("only managers can see the notices", async () => {
  const t = newBackend();
  const guildId = await addGuild(t);
  await report(t, guildId, "0");
  await expect(t.query(api.guilds.permissionNotices, { guildId, bot: member })).rejects.toThrow(
    /bot managers can do this/,
  );
  await expect(t.query(api.guilds.permissionNotices, { guildId })).rejects.toThrow(/Sign in/);
});

test("Connect shows once the server has a soundboard tracker", async () => {
  const t = newBackend();
  const guildId = await addGuild(t);
  await report(t, guildId, without("connect"));
  expect(await notices(t, guildId)).toEqual([]);
  await t.run((ctx) =>
    ctx.db.insert("trackers", {
      guildId,
      key: "airhorn",
      name: "Airhorn",
      kind: "soundboard",
      emoji: "🔊",
      emojiDisplay: "🔊",
      access: "everyone",
      roleIds: [],
      allowSelf: true,
      channelMode: "all",
      channelIds: [],
      enabled: true,
      createdAt: 1,
    }),
  );
  expect(await notices(t, guildId)).toEqual(["connect"]);
});
