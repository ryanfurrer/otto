import { expect, test } from "vitest";
import { api } from "./_generated/api";
import { newBackend, signIn } from "./test.setup";

test("settings are null when signed out", async () => {
  const t = newBackend();
  expect(await t.query(api.member.settings, {})).toBeNull();
});

test("a new user has no timezone and shows on leaderboards", async () => {
  const t = newBackend();
  const { as } = await signIn(t);
  expect(await as.query(api.member.settings, {})).toMatchObject({
    timezone: null,
    hideFromLeaderboards: false,
  });
});

test("updateSettings saves a timezone, and null clears it", async () => {
  const t = newBackend();
  const { as } = await signIn(t);
  await as.mutation(api.member.updateSettings, { timezone: "Europe/London" });
  expect((await as.query(api.member.settings, {}))?.timezone).toBe("Europe/London");

  await as.mutation(api.member.updateSettings, { timezone: null });
  expect((await as.query(api.member.settings, {}))?.timezone).toBeNull();
});

test("updateSettings leaves fields it wasn't given alone", async () => {
  const t = newBackend();
  const { as } = await signIn(t, { timezone: "Asia/Tokyo" });
  await as.mutation(api.member.updateSettings, { hideFromLeaderboards: true });
  expect(await as.query(api.member.settings, {})).toMatchObject({
    timezone: "Asia/Tokyo",
    hideFromLeaderboards: true,
  });
});

test("updateSettings refuses a made-up timezone", async () => {
  const t = newBackend();
  const { as } = await signIn(t);
  await expect(
    as.mutation(api.member.updateSettings, { timezone: "Mars/Olympus" }),
  ).rejects.toThrow(/isn't a valid timezone/);
});

test("updateSettings refuses a signed-out caller", async () => {
  const t = newBackend();
  await expect(
    t.mutation(api.member.updateSettings, { hideFromLeaderboards: true }),
  ).rejects.toThrow(/Sign in first/);
});

test("one user's settings never touch another's", async () => {
  const t = newBackend();
  const alice = await signIn(t, { discordId: "1" });
  const bob = await signIn(t, { discordId: "2" });
  await alice.as.mutation(api.member.updateSettings, { timezone: "Europe/Paris" });
  expect((await bob.as.query(api.member.settings, {}))?.timezone).toBeNull();
});
