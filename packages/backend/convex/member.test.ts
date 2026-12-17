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

// ------------------------------------------------- timezone from the device

test("a member's device fills in a missing timezone", async () => {
  const t = newBackend();
  const { as } = await signIn(t);
  expect(await as.mutation(api.member.adoptDeviceTimezone, { timezone: "America/Chicago" })).toBe(
    "America/Chicago",
  );
  expect(await as.query(api.member.settings, {})).toMatchObject({
    timezone: "America/Chicago",
    timezoneSource: "device",
  });
});

test("the device only fills it in once", async () => {
  const t = newBackend();
  const { as } = await signIn(t);
  await as.mutation(api.member.adoptDeviceTimezone, { timezone: "America/Chicago" });
  // Travelling: a second device in another timezone changes nothing.
  expect(await as.mutation(api.member.adoptDeviceTimezone, { timezone: "Asia/Tokyo" })).toBeNull();
  expect((await as.query(api.member.settings, {}))?.timezone).toBe("America/Chicago");
});

test("the device never overwrites a timezone they chose", async () => {
  const t = newBackend();
  const { as } = await signIn(t);
  await as.mutation(api.member.updateSettings, { timezone: "Europe/London" });
  expect(await as.mutation(api.member.adoptDeviceTimezone, { timezone: "America/Chicago" })).toBeNull();
  expect(await as.query(api.member.settings, {})).toMatchObject({
    timezone: "Europe/London",
    timezoneSource: "chosen",
  });
});

test("the device respects choosing each server's timezone", async () => {
  const t = newBackend();
  const { as } = await signIn(t);
  await as.mutation(api.member.updateSettings, { timezone: null });
  expect(await as.mutation(api.member.adoptDeviceTimezone, { timezone: "America/Chicago" })).toBeNull();
  expect(await as.query(api.member.settings, {})).toMatchObject({
    timezone: null,
    timezoneSource: "servers",
  });
});

test("a timezone set before sources existed counts as chosen", async () => {
  const t = newBackend();
  const { as } = await signIn(t, { timezone: "Europe/Berlin" });
  expect((await as.query(api.member.settings, {}))?.timezoneSource).toBe("chosen");
  expect(await as.mutation(api.member.adoptDeviceTimezone, { timezone: "America/Chicago" })).toBeNull();
});

test("the device can't set a made-up timezone", async () => {
  const t = newBackend();
  const { as } = await signIn(t);
  expect(await as.mutation(api.member.adoptDeviceTimezone, { timezone: "Mars/Olympus" })).toBeNull();
  expect((await as.query(api.member.settings, {}))?.timezone).toBeNull();
});

test("signed out, the device does nothing", async () => {
  const t = newBackend();
  expect(await t.mutation(api.member.adoptDeviceTimezone, { timezone: "America/Chicago" })).toBeNull();
});
