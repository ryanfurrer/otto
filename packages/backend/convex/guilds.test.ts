/**
 * Who may manage a server. Every manager* function goes through the same
 * check, so testing one of them covers the rule for all.
 */
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { api } from "./_generated/api";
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
  ).rejects.toThrow(/don't have permission/);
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
  await expect(as.query(api.guilds.getSettings, { guildId })).rejects.toThrow(/expired/);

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
  await expect(as.query(api.guilds.getSettings, { guildId })).rejects.toThrow(/don't have permission/);
});

test("signed-out visitors are refused", async () => {
  const t = newBackend();
  const guildId = await addGuild(t);
  await expect(t.query(api.guilds.getSettings, { guildId })).rejects.toThrow(/Sign in first/);
});

test("settings say whether AI answers are on, whether AI is set up, and the daily cap", async () => {
  const t = newBackend();
  const guildId = await addGuild(t);
  const manage = { guildId, bot: bot({ isAdmin: true }) };

  // Off until a manager turns it on, and no AI key on this bot.
  await expect(t.query(api.guilds.getSettings, manage)).resolves.toMatchObject({
    aiAnswers: false,
    aiAnswersUseReplies: false,
    aiAvailable: false,
    aiPerDay: 100,
  });

  vi.stubEnv("ANTHROPIC_API_KEY", "sk-test");
  await t.mutation(api.guilds.updateSettings, { ...manage, aiAnswers: true, aiAnswersUseReplies: true });
  await t.run((ctx) =>
    ctx.db.insert("limitOverrides", { key: "aiAnswersPerDay", guildId, value: 20, updatedBy: "staff", updatedAt: 0 }),
  );
  await expect(t.query(api.guilds.getSettings, manage)).resolves.toMatchObject({
    aiAnswers: true,
    aiAnswersUseReplies: true,
    aiAvailable: true,
    aiPerDay: 20,
  });
});

test("list limits come from the server's overrides, and the owner skips the ones they can", async () => {
  const t = newBackend();
  const guildId = await addGuild(t);
  const manage = { guildId, bot: bot({ isAdmin: true }) };

  await expect(t.query(api.guilds.listLimits, manage)).resolves.toEqual({
    trackers: 25,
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
    liveAlerts: null,
    pingRoles: null,
    summaries: null,
    postChannels: null,
    summariesPerDay: null,
    summaryCooldownSeconds: null,
    replies: 50,
  });
});
