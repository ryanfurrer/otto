/**
 * Live alerts' default channel (a server setting) and moving every alert to
 * one channel.
 */
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { api } from "./_generated/api";
import { addGuild, newBackend } from "./test.setup";

type Backend = ReturnType<typeof newBackend>;

const SECRET = "test-bot-secret";
beforeEach(() => vi.stubEnv("BOT_SECRET", SECRET));
afterEach(() => vi.unstubAllEnvs());

const asAdmin = { secret: SECRET, userId: "42", isAdmin: true, roleIds: [] };
const LIVE = "111111111111111111";
const GENERAL = "222222222222222222";
const OTHER = "333333333333333333";

/** A followed streamer, and this server's alert for them in `channelId`. */
async function addAlert(t: Backend, login: string, channelId: string, guildId = "g1") {
  return await t.run(async (ctx) => {
    const sourceId = await ctx.db.insert("streamSources", {
      platform: "twitch",
      externalId: `id-${login}`,
      login,
      displayName: login,
      isLive: false,
      eventSubIds: ["a", "b"],
    });
    return await ctx.db.insert("streamSubscriptions", {
      guildId,
      sourceId,
      channelId,
      pingRoleIds: [],
      addedBy: "42",
      createdAt: Date.now(),
    });
  });
}

const settings = (t: Backend) => t.query(api.guilds.getSettings, { guildId: "g1", bot: asAdmin });
const auditRows = (t: Backend) =>
  t.run((ctx) =>
    ctx.db
      .query("auditLog")
      .filter((q) => q.eq(q.field("guildId"), "g1"))
      .collect(),
  );

test("a server has no default live alert channel until a manager picks one", async () => {
  const t = newBackend();
  await addGuild(t);
  expect((await settings(t)).liveAlertChannelId).toBeNull();

  await t.mutation(api.guilds.updateSettings, { guildId: "g1", bot: asAdmin, liveAlertChannelId: LIVE });
  expect((await settings(t)).liveAlertChannelId).toBe(LIVE);
  expect((await auditRows(t)).map((r) => r.details)).toEqual([`live alert channel → <#${LIVE}>`]);

  // Picking the same channel again changes nothing.
  expect(
    await t.mutation(api.guilds.updateSettings, { guildId: "g1", bot: asAdmin, liveAlertChannelId: LIVE }),
  ).toEqual({ changed: false });

  // null clears it.
  await t.mutation(api.guilds.updateSettings, { guildId: "g1", bot: asAdmin, liveAlertChannelId: null });
  expect((await settings(t)).liveAlertChannelId).toBeNull();
  expect((await auditRows(t)).map((r) => r.details)).toContain("live alert channel → none");
});

test("the default live alert channel must be a channel id", async () => {
  const t = newBackend();
  await addGuild(t);
  await expect(
    t.mutation(api.guilds.updateSettings, { guildId: "g1", bot: asAdmin, liveAlertChannelId: "#live" }),
  ).rejects.toThrow(/isn't a channel/);
  expect((await settings(t)).liveAlertChannelId).toBeNull();
});

test("setting a default leaves existing alerts where they are", async () => {
  const t = newBackend();
  await addGuild(t);
  await addAlert(t, "alpha", GENERAL);
  await t.mutation(api.guilds.updateSettings, { guildId: "g1", bot: asAdmin, liveAlertChannelId: LIVE });
  const alerts = await t.query(api.streams.list, { guildId: "g1", bot: asAdmin });
  expect(alerts.map((a) => a.channelId)).toEqual([GENERAL]);
});

test("moving all alerts points every alert in the server at one channel", async () => {
  const t = newBackend();
  await addGuild(t);
  await addGuild(t, "g2");
  await addAlert(t, "alpha", GENERAL);
  await addAlert(t, "beta", OTHER);
  await addAlert(t, "gamma", LIVE);
  await addAlert(t, "delta", OTHER, "g2");

  expect(await t.mutation(api.streams.moveAll, { guildId: "g1", bot: asAdmin, channelId: LIVE })).toEqual({
    moved: 2,
  });
  const alerts = await t.query(api.streams.list, { guildId: "g1", bot: asAdmin });
  expect(alerts.map((a) => a.channelId)).toEqual([LIVE, LIVE, LIVE]);
  // Another server's alerts stay put.
  const theirs = await t.query(api.streams.list, { guildId: "g2", bot: asAdmin });
  expect(theirs.map((a) => a.channelId)).toEqual([OTHER]);

  const rows = await auditRows(t);
  expect(rows.map((r) => [r.action, r.details])).toEqual([["stream.moveAll", `2 alerts → <#${LIVE}>`]]);

  // Nothing left to move: no audit row.
  expect(await t.mutation(api.streams.moveAll, { guildId: "g1", bot: asAdmin, channelId: LIVE })).toEqual({
    moved: 0,
  });
  expect(await auditRows(t)).toHaveLength(1);
});

test("moving all alerts needs a channel id and a manager", async () => {
  const t = newBackend();
  await addGuild(t);
  await expect(t.mutation(api.streams.moveAll, { guildId: "g1", bot: asAdmin, channelId: "live" })).rejects.toThrow(
    /isn't a channel/,
  );
  await expect(
    t.mutation(api.streams.moveAll, {
      guildId: "g1",
      bot: { ...asAdmin, isAdmin: false, roleIds: ["role-other"] },
      channelId: LIVE,
    }),
  ).rejects.toThrow(/bot managers can do this/);
});

test("deleting server data resets the default channel, and restoring brings it back", async () => {
  const t = newBackend();
  await addGuild(t);
  await t.mutation(api.guilds.updateSettings, { guildId: "g1", bot: asAdmin, liveAlertChannelId: LIVE });

  await t.mutation(api.guildData.deleteData, { guildId: "g1", bot: asAdmin });
  expect((await settings(t)).liveAlertChannelId).toBeNull();

  const deletion = (await t.run((ctx) => ctx.db.query("guildDeletions").first()))!;
  await t.mutation(api.guildData.restoreData, { guildId: "g1", bot: asAdmin, deletionId: deletion._id });
  expect((await settings(t)).liveAlertChannelId).toBe(LIVE);
});
