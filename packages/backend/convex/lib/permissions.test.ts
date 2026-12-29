import { expect, test } from "vitest";
import {
  INVITE_PERMISSIONS,
  INVITE_PERMISSIONS_STRING,
  OTTO_PERMISSIONS,
  inviteLink,
  missingPermissions,
} from "./permissions";

const all = INVITE_PERMISSIONS;
const without = (...keys: string[]) =>
  OTTO_PERMISSIONS.filter((p) => !keys.includes(p.key))
    .reduce((sum, p) => sum | p.bit, BigInt(0))
    .toString();

test("the invite asks for what it always has, plus threads and voice", () => {
  // 216064 was the first invite; the thread permissions were added later.
  // Add Reactions and Manage Messages were dropped once ratings moved to buttons.
  // Connect was added for soundboard trackers.
  expect(INVITE_PERMISSIONS_STRING).toBe("309238909952");
  expect(all).toBe(BigInt(309238909952));
});

test("each permission has its own bit, a label and a feature", () => {
  expect(new Set(OTTO_PERMISSIONS.map((p) => p.bit)).size).toBe(OTTO_PERMISSIONS.length)
  expect(new Set(OTTO_PERMISSIONS.map((p) => p.key)).size).toBe(OTTO_PERMISSIONS.length)
  for (const p of OTTO_PERMISSIONS) {
    expect(p.label).not.toBe("");
    expect(p.feature).not.toBe("");
  }
});

test("nothing is missing until the bot reports", () => {
  expect(missingPermissions(undefined)).toEqual([]);
  expect(missingPermissions("not a number")).toEqual([]);
});

test("nothing is missing when Otto has them all", () => {
  expect(missingPermissions(INVITE_PERMISSIONS_STRING)).toEqual([]);
  // Plus others Otto wasn't asked for.
  expect(missingPermissions((all | BigInt(1) << BigInt(40)).toString())).toEqual([]);
});

test("Administrator has every permission", () => {
  expect(missingPermissions("8")).toEqual([]);
});

test("the old invite is missing the later ones", () => {
  expect(missingPermissions("216064").map((p) => p.key)).toEqual([
    "connect",
    "createPublicThreads",
    "sendMessagesInThreads",
  ]);
});

test("one missing permission is returned with what it's for", () => {
  expect(missingPermissions(without("createPublicThreads"))).toEqual([
    expect.objectContaining({
      key: "createPublicThreads",
      label: "Create Public Threads",
      feature: "Ask Otto in Discord",
      relevant: "askOtto",
    }),
  ]);
});

test("a server with no permissions is missing every one", () => {
  expect(missingPermissions("0")).toHaveLength(OTTO_PERMISSIONS.length);
});

test("the invite link", () => {
  const url = new URL(inviteLink({ clientId: "123" }));
  expect(url.origin + url.pathname).toBe("https://discord.com/oauth2/authorize");
  expect(Object.fromEntries(url.searchParams)).toEqual({
    client_id: "123",
    scope: "bot applications.commands",
    permissions: INVITE_PERMISSIONS_STRING,
  });
});

test("the invite link preselects a server", () => {
  const params = new URL(inviteLink({ clientId: "123", guildId: "555" })).searchParams;
  expect(params.get("guild_id")).toBe("555");
  expect(params.get("disable_guild_select")).toBe("true");
  expect(params.get("redirect_uri")).toBeNull();
});

test("the invite link can bring people back to the dashboard", () => {
  const params = new URL(
    inviteLink({ clientId: "123", guildId: "555", redirectUri: "https://otto.test/discord/callback" }),
  ).searchParams;
  expect(params.get("scope")).toBe("bot applications.commands identify guilds");
  expect(params.get("redirect_uri")).toBe("https://otto.test/discord/callback");
  expect(params.get("response_type")).toBe("code");
  expect(params.get("state")).toBe("add");
});
