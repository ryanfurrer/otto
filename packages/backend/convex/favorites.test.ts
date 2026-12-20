/**
 * Favorite servers: starring and unstarring, the limit, favorites coming
 * first in the member home and the server switcher, and dropping them when
 * Otto leaves a server.
 */
import { afterEach, expect, test, vi } from "vitest";
import { api, internal } from "./_generated/api";
import { FAVORITES_MAX } from "./lib/favorites";
import { FAVORITES_BATCH } from "./member";
import { newBackend, signIn } from "./test.setup";

type Backend = ReturnType<typeof newBackend>;

/** Servers Otto is in, each with a fresh permission check saying `discordId` is a member. */
async function memberOf(t: Backend, discordId: string, servers: { guildId: string; name: string }[]) {
  await t.run(async (ctx) => {
    for (const { guildId, name } of servers) {
      await ctx.db.insert("guilds", {
        guildId,
        name,
        active: true,
        timezone: "America/Chicago",
        weekStart: "monday",
        managerRoleIds: [],
        joinedAt: 0,
      });
      await ctx.db.insert("permissionCache", {
        guildId,
        discordId,
        isMember: true,
        canManage: false,
        isAdmin: false,
        checkedAt: Date.now(),
      });
    }
  });
}

const SERVERS = [
  { guildId: "a", name: "Alpha" },
  { guildId: "b", name: "Bravo" },
  { guildId: "c", name: "Charlie" },
];

test("starring and unstarring a server", async () => {
  const t = newBackend();
  const { as } = await signIn(t);
  expect(await as.query(api.member.favorites, {})).toEqual([]);

  await as.mutation(api.member.setFavorite, { guildId: "b", favorite: true });
  await as.mutation(api.member.setFavorite, { guildId: "b", favorite: true }); // twice is fine
  await as.mutation(api.member.setFavorite, { guildId: "c", favorite: true });
  expect(await as.query(api.member.favorites, {})).toEqual(["b", "c"]);

  await as.mutation(api.member.setFavorite, { guildId: "b", favorite: false });
  expect(await as.query(api.member.favorites, {})).toEqual(["c"]);
});

test("signed out, there are no favorites and starring is refused", async () => {
  const t = newBackend();
  expect(await t.query(api.member.favorites, {})).toEqual([]);
  await expect(t.mutation(api.member.setFavorite, { guildId: "a", favorite: true })).rejects.toThrow(/Sign in/);
});

test(`at most ${FAVORITES_MAX} favorites`, async () => {
  const t = newBackend();
  const { userId, as } = await signIn(t);
  const full = Array.from({ length: FAVORITES_MAX }, (_, i) => `g${i}`);
  await t.run((ctx) => ctx.db.patch(userId, { favoriteGuildIds: full }));

  await expect(as.mutation(api.member.setFavorite, { guildId: "one-more", favorite: true })).rejects.toThrow(
    /up to 25 servers/,
  );
  // Unstarring still works when full.
  await as.mutation(api.member.setFavorite, { guildId: "g0", favorite: false });
  await as.mutation(api.member.setFavorite, { guildId: "one-more", favorite: true });
  expect(await as.query(api.member.favorites, {})).toHaveLength(FAVORITES_MAX);
});

test("the member home lists favorites first, each part by name", async () => {
  const t = newBackend();
  const { discordId, as } = await signIn(t);
  await memberOf(t, discordId, SERVERS);
  await as.mutation(api.member.setFavorite, { guildId: "c", favorite: true });

  const home = await as.query(api.member.home, { period: "week" });
  expect(home!.servers.map((s) => [s.name, s.favorite])).toEqual([
    ["Charlie", true],
    ["Alpha", false],
    ["Bravo", false],
  ]);
});

test("the server switcher lists favorites first too", async () => {
  const t = newBackend();
  const { discordId, as } = await signIn(t);
  await memberOf(t, discordId, SERVERS);
  await as.mutation(api.member.setFavorite, { guildId: "c", favorite: true });
  await as.mutation(api.member.setFavorite, { guildId: "b", favorite: true });

  const servers = await as.query(api.access.myServers, {});
  expect(servers.map((s) => [s.name, s.favorite])).toEqual([
    ["Bravo", true],
    ["Charlie", true],
    ["Alpha", false],
  ]);
});

test("a starred server you've left just isn't listed", async () => {
  const t = newBackend();
  const { discordId, as } = await signIn(t);
  await memberOf(t, discordId, SERVERS.slice(0, 2));
  await as.mutation(api.member.setFavorite, { guildId: "gone", favorite: true });
  const servers = await as.query(api.access.myServers, {});
  expect(servers.map((s) => s.guildId)).toEqual(["a", "b"]);
});

const SECRET = "test-bot-secret";
afterEach(() => {
  vi.unstubAllEnvs();
  vi.useRealTimers();
});

/** Otto leaves `guildId`, as the bot reports it, and the batches it schedules run. */
async function ottoLeaves(t: Backend, guildId: string) {
  vi.stubEnv("BOT_SECRET", SECRET);
  vi.useFakeTimers();
  await t.mutation(api.guilds.leaveFromBot, { secret: SECRET, guildId });
  await t.finishAllScheduledFunctions(vi.runAllTimers);
}

/** Someone else, with these favorites already set. */
async function personWith(t: Backend, discordId: string, favoriteGuildIds: string[]) {
  return await t.run((ctx) =>
    ctx.db.insert("users", {
      discordId,
      username: `user${discordId}`,
      name: `User ${discordId}`,
      avatarUrl: "",
      favoriteGuildIds,
    }),
  );
}

const favoritesOf = (t: Backend, userId: Awaited<ReturnType<typeof personWith>>) =>
  t.run(async (ctx) => (await ctx.db.get(userId))!.favoriteGuildIds);

test("when Otto leaves a server, it comes off everyone's favorites, and only that server", async () => {
  const t = newBackend();
  const { discordId, as } = await signIn(t);
  await memberOf(t, discordId, SERVERS);
  await as.mutation(api.member.setFavorite, { guildId: "a", favorite: true });
  await as.mutation(api.member.setFavorite, { guildId: "b", favorite: true });
  const other = await personWith(t, "2000", ["b", "c"]);
  const untouched = await personWith(t, "3000", ["c"]);

  await ottoLeaves(t, "b");

  expect(await as.query(api.member.favorites, {})).toEqual(["a"]);
  expect(await favoritesOf(t, other)).toEqual(["c"]);
  expect(await favoritesOf(t, untouched)).toEqual(["c"]);
});

test("leaving works through every batch of people", async () => {
  const t = newBackend();
  await memberOf(t, "1000", SERVERS);
  const people = [];
  for (let i = 0; i <= FAVORITES_BATCH; i++) people.push(await personWith(t, `p${i}`, ["a", "b"]));

  await ottoLeaves(t, "a");

  for (const id of [people[0], people[FAVORITES_BATCH]]) expect(await favoritesOf(t, id)).toEqual(["b"]);
});

test("if Otto is back before the batch runs, favorites stay", async () => {
  const t = newBackend();
  await memberOf(t, "1000", SERVERS);
  const person = await personWith(t, "2000", ["a", "b"]);
  // Already active again: nothing is dropped.
  await t.mutation(internal.member.dropLeftFavorites, { guildId: "a" });
  expect(await favoritesOf(t, person)).toEqual(["a", "b"]);
});

test("the one-time cleanup drops favorites of servers Otto isn't in", async () => {
  const t = newBackend();
  await memberOf(t, "1000", SERVERS);
  await t.run(async (ctx) => {
    const c = await ctx.db
      .query("guilds")
      .withIndex("by_guildId", (q) => q.eq("guildId", "c"))
      .unique();
    await ctx.db.patch(c!._id, { active: false });
  });
  const person = await personWith(t, "2000", ["a", "c", "never-joined", "b"]);
  const none = await personWith(t, "3000", []);

  await t.mutation(internal.member.dropLeftFavorites, {});

  expect(await favoritesOf(t, person)).toEqual(["a", "b"]);
  expect(await favoritesOf(t, none)).toEqual([]);
});
