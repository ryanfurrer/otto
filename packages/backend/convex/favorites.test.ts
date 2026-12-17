/**
 * Favorite servers: starring and unstarring, the limit, and favorites coming
 * first in the member home and the server switcher.
 */
import { expect, test } from "vitest";
import { api } from "./_generated/api";
import { FAVORITES_MAX } from "./lib/favorites";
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
