import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { ButtonStyle, type Guild } from "discord.js";
import { INVITE_PERMISSIONS_STRING } from "@repo/backend/convex/lib/permissions";
import {
  botPermissions,
  forgetPermissions,
  missingPermissionReply,
  PERMISSION_APPROVER,
  reportPermissions,
  updatePermissionsRow,
} from "./permissions";

beforeEach(() => vi.stubEnv("DISCORD_CLIENT_ID", "1234"));
afterEach(() => vi.unstubAllEnvs());

test("the button is a link to Otto's authorize page for that server", () => {
  const [button] = updatePermissionsRow("555").toJSON().components;
  expect(button).toMatchObject({ label: "Update permissions", style: ButtonStyle.Link });
  const url = new URL((button as { url: string }).url);
  expect(url.origin + url.pathname).toBe("https://discord.com/oauth2/authorize");
  expect(Object.fromEntries(url.searchParams)).toMatchObject({
    client_id: "1234",
    guild_id: "555",
    permissions: INVITE_PERMISSIONS_STRING,
  });
});

test("the bot's own client id can be given", () => {
  const [button] = updatePermissionsRow("555", "999").toJSON().components;
  expect(new URL((button as { url: string }).url).searchParams.get("client_id")).toBe("999");
});

test("a missing permission reply says who can fix it and carries the button", () => {
  const reply = missingPermissionReply("Otto can't open threads here.", "555");
  expect(reply.content).toBe(`Otto can't open threads here. ${PERMISSION_APPROVER}`);
  expect(reply.content).not.toContain("·");
  expect(reply.components).toHaveLength(1);
});

// ------------------------------------------------------------ reporting

const guildWith = (id: string, bitfield: bigint | null) =>
  ({ id, members: { me: bitfield === null ? null : { permissions: { bitfield } } } }) as unknown as Guild;

test("Otto's permissions are reported as a string", () => {
  expect(botPermissions(guildWith("a", BigInt(309238909952)))).toBe("309238909952");
  expect(botPermissions(guildWith("a", null))).toBeUndefined();
});

test("a report goes the first time, and again only when it changed", async () => {
  const send = vi.fn(async () => {});
  const guild = guildWith("g-changes", BigInt(8));
  await reportPermissions(guild, send);
  await reportPermissions(guild, send);
  expect(send).toHaveBeenCalledTimes(1);
  expect(send).toHaveBeenCalledWith("g-changes", "8");
  await reportPermissions(guildWith("g-changes", BigInt(9)), send);
  expect(send).toHaveBeenCalledTimes(2);
  expect(send).toHaveBeenLastCalledWith("g-changes", "9");
});

test("each server is reported on its own", async () => {
  const send = vi.fn(async () => {});
  await reportPermissions(guildWith("g-one", BigInt(8)), send);
  await reportPermissions(guildWith("g-two", BigInt(8)), send);
  expect(send).toHaveBeenCalledTimes(2);
});

test("nothing is reported when Otto's member isn't known", async () => {
  const send = vi.fn(async () => {});
  await reportPermissions(guildWith("g-unknown", null), send);
  expect(send).not.toHaveBeenCalled();
});

test("a failed report is tried again next time", async () => {
  vi.spyOn(console, "warn").mockImplementation(() => {});
  const send = vi.fn().mockRejectedValueOnce(new Error("down")).mockResolvedValue(undefined);
  const guild = guildWith("g-fails", BigInt(8));
  await reportPermissions(guild, send);
  await reportPermissions(guild, send);
  expect(send).toHaveBeenCalledTimes(2);
  await reportPermissions(guild, send);
  expect(send).toHaveBeenCalledTimes(2);
});

test("leaving a server means reporting afresh if Otto comes back", async () => {
  const send = vi.fn(async () => {});
  const guild = guildWith("g-leaves", BigInt(8));
  await reportPermissions(guild, send);
  forgetPermissions("g-leaves");
  await reportPermissions(guild, send);
  expect(send).toHaveBeenCalledTimes(2);
});
