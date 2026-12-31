/**
 * Who may manage a server. Every manager* function goes through the same
 * check, so testing one of them covers the rule for all.
 */
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { api, internal } from "./_generated/api";
import { LIMITS } from "./lib/limits";
import { addGuild, newBackend, signIn } from "./test.setup";

const SECRET = "test-bot-secret";
beforeEach(() => vi.stubEnv("BOT_SECRET", SECRET));
afterEach(() => vi.unstubAllEnvs());

const bot = (fields: { isAdmin?: boolean; roleIds?: string[] }) => ({
  secret: SECRET,
  userId: "42",
  isAdmin: fields.isAdmin ?? false,
  roleIds: fields.roleIds ?? [],
});

test("the bot can manage for a server admin", async () => {
  const t = newBackend();
  const guildId = await addGuild(t);
  const settings = await t.query(api.guilds.getSettings, { guildId, bot: bot({ isAdmin: true }) });
  expect(settings.viewer).toEqual({ discordId: "42", isAdmin: true });
});

test("the bot can manage for someone with a manager role", async () => {
  const t = newBackend();
  const guildId = await addGuild(t);
  await expect(
    t.query(api.guilds.getSettings, { guildId, bot: bot({ roleIds: ["role-managers"] }) }),
  ).resolves.toMatchObject({ guildId });
});

test("the bot is refused for a regular member", async () => {
  const t = newBackend();
  const guildId = await addGuild(t);
  await expect(
    t.query(api.guilds.getSettings, { guildId, bot: bot({ roleIds: ["role-other"] }) }),
  ).rejects.toThrow(/admins can do this/);
});

test("a wrong bot secret is refused", async () => {
  const t = newBackend();
  const guildId = await addGuild(t);
  await expect(
    t.query(api.guilds.getSettings, {
      guildId,
      bot: { ...bot({ isAdmin: true }), secret: "guess" },
    }),
  ).rejects.toThrow(/Invalid bot secret/);
});

test("the dashboard needs a fresh permission check", async () => {
  const t = newBackend();
  const guildId = await addGuild(t);
  const { as, discordId } = await signIn(t);

  // Never checked: the dashboard is told to refresh.
  await expect(as.query(api.guilds.getSettings, { guildId })).rejects.toThrow(/needs a fresh check/);

  // Checked just now as a manager: allowed.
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
  await expect(as.query(api.guilds.getSettings, { guildId })).resolves.toMatchObject({ guildId });
});

test("the dashboard refuses a member who can't manage", async () => {
  const t = newBackend();
  const guildId = await addGuild(t);
  const { as, discordId } = await signIn(t);
  await t.run((ctx) =>
    ctx.db.insert("permissionCache", {
      guildId,
      discordId,
      isMember: true,
      canManage: false,
      isAdmin: false,
      checkedAt: Date.now(),
    }),
  );
  await expect(as.query(api.guilds.getSettings, { guildId })).rejects.toThrow(/admins can do this/);
});

test("signed-out visitors are refused", async () => {
  const t = newBackend();
  const guildId = await addGuild(t);
  await expect(t.query(api.guilds.getSettings, { guildId })).rejects.toThrow(/Sign in first/);
});

const ALL_AI = {
  aiFeatures: true,
  summaries: true,
  aiAnswers: true,
  aiAnswersUseReplies: true,
  ratingReactions: true,
  feedbackWriteUps: true,
};
const NO_AI = Object.fromEntries(Object.keys(ALL_AI).map((key) => [key, false]));

async function storeAi(t: ReturnType<typeof newBackend>, fields: Partial<typeof ALL_AI>) {
  await t.run(async (ctx) => {
    const guild = await ctx.db.query("guilds").first();
    await ctx.db.patch(guild!._id, fields);
  });
}

test("AI is off until an admin turns it on, and then every part is on", async () => {
  const t = newBackend();
  const guildId = await addGuild(t);
  const manage = { guildId, bot: bot({ isAdmin: true }) };
  await expect(t.query(api.guilds.getSettings, manage)).resolves.toMatchObject(NO_AI);
  await expect(t.mutation(api.guilds.updateSettings, { ...manage, aiAnswers: false })).rejects.toThrow(/Turn them on first/);

  await t.mutation(api.guilds.updateSettings, { ...manage, aiFeatures: true });
  await expect(t.query(api.guilds.getSettings, manage)).resolves.toMatchObject(ALL_AI);
});

test("only people who can manage Otto can turn AI features on", async () => {
  const t = newBackend();
  const guildId = await addGuild(t);
  await expect(
    t.mutation(api.guilds.updateSettings, { guildId, bot: bot({ isAdmin: false }), aiFeatures: true }),
  ).rejects.toThrow();
  await expect(t.query(api.guilds.getSettings, { guildId, bot: bot({ isAdmin: true }) })).resolves.toMatchObject(NO_AI);
});

test("turning AI features off and on again keeps what the server opted out of", async () => {
  const t = newBackend();
  const guildId = await addGuild(t);
  const manage = { guildId, bot: bot({ isAdmin: true }) };
  await t.mutation(api.guilds.updateSettings, { ...manage, aiFeatures: true });
  await t.mutation(api.guilds.updateSettings, { ...manage, summaries: false });

  await t.mutation(api.guilds.updateSettings, { ...manage, aiFeatures: false });
  await expect(t.query(api.guilds.getSettings, manage)).resolves.toMatchObject(NO_AI);
  await expect(t.mutation(internal.summaries.reserve, { guildId, userId: "8" })).rejects.toThrow(/are off/);

  await t.mutation(api.guilds.updateSettings, { ...manage, aiFeatures: true });
  await expect(t.query(api.guilds.getSettings, manage)).resolves.toMatchObject({ ...ALL_AI, summaries: false });
});

test("a server that used AI before the main switch gets every part, and can still opt out of one", async () => {
  const t = newBackend();
  const guildId = await addGuild(t);
  const manage = { guildId, bot: bot({ isAdmin: true }) };
  await storeAi(t, { summaries: true, aiAnswers: false, feedbackWriteUps: false });
  await expect(t.query(api.guilds.getSettings, manage)).resolves.toMatchObject(ALL_AI);

  await t.mutation(api.guilds.updateSettings, { ...manage, summaries: false });
  await expect(t.query(api.guilds.getSettings, manage)).resolves.toMatchObject({ ...ALL_AI, summaries: false });
  await t.mutation(api.guilds.updateSettings, { ...manage, aiAnswers: false });
  await expect(t.query(api.guilds.getSettings, manage)).resolves.toMatchObject({
    ...ALL_AI,
    summaries: false,
    aiAnswers: false,
    aiAnswersUseReplies: false,
  });
});

test("Overview asks about AI features until someone chooses, and only if the bot can use AI", async () => {
  const t = newBackend();
  const guildId = await addGuild(t);
  const manage = { guildId, bot: bot({ isAdmin: true }) };
  const asks = async () => (await t.query(api.guilds.overview, manage)).askAboutAi;

  vi.stubEnv("ANTHROPIC_API_KEY", "");
  expect(await asks()).toBe(false);
  vi.stubEnv("ANTHROPIC_API_KEY", "test-key");
  expect(await asks()).toBe(true);

  await t.mutation(api.guilds.updateSettings, { ...manage, aiFeatures: false });
  expect(await asks()).toBe(false);
  await t.mutation(api.guilds.updateSettings, { ...manage, aiFeatures: true });
  await expect(t.query(api.guilds.getSettings, manage)).resolves.toMatchObject(ALL_AI);
  expect(await asks()).toBe(false);
});

test("settings show the server's own daily cap on AI answers", async () => {
  const t = newBackend();
  const guildId = await addGuild(t);
  const manage = { guildId, bot: bot({ isAdmin: true }) };
  await expect(t.query(api.guilds.getSettings, manage)).resolves.toMatchObject({ aiPerDay: LIMITS.aiAnswersPerDay.default });
  await t.run((ctx) =>
    ctx.db.insert("limitOverrides", { key: "aiAnswersPerDay", guildId, value: 20, updatedBy: "staff", updatedAt: 0 }),
  );
  await expect(t.query(api.guilds.getSettings, manage)).resolves.toMatchObject({ aiPerDay: 20 });
});

test("list limits come from the server's overrides, and the owner skips the ones they can", async () => {
  const t = newBackend();
  const guildId = await addGuild(t);
  const manage = { guildId, bot: bot({ isAdmin: true }) };

  await expect(t.query(api.guilds.listLimits, manage)).resolves.toEqual({
    trackers: 25,
    matchups: 5,
    liveAlerts: 50,
    pingRoles: 5,
    summaries: 10,
    postChannels: 5,
    summariesPerDay: 50,
    summaryCooldownSeconds: 30,
    replies: 50,
  });

  await t.run((ctx) =>
    ctx.db.insert("limitOverrides", {
      key: "schedulesPerServer",
      guildId,
      value: 3,
      updatedBy: "staff",
      updatedAt: 0,
    }),
  );
  // A staff-set default for every server applies too, under a server's own override.
  await t.run((ctx) =>
    ctx.db.insert("limitOverrides", { key: "summariesPerDay", value: 80, updatedBy: "staff", updatedAt: 0 }),
  );
  await expect(t.query(api.guilds.listLimits, manage)).resolves.toMatchObject({ summaries: 3, summariesPerDay: 80 });

  vi.stubEnv("OTTO_OWNER_DISCORD_ID", "42");
  await expect(t.query(api.guilds.listLimits, manage)).resolves.toEqual({
    trackers: 25,
    matchups: 5,
    liveAlerts: null,
    pingRoles: null,
    summaries: null,
    postChannels: null,
    summariesPerDay: null,
    summaryCooldownSeconds: null,
    replies: 50,
  });
});
