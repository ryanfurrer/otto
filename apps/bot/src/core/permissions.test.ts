import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { ButtonStyle } from "discord.js";
import { INVITE_PERMISSIONS_STRING } from "@repo/backend/convex/lib/permissions";
import { missingPermissionReply, PERMISSION_APPROVER, updatePermissionsRow } from "./permissions";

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
