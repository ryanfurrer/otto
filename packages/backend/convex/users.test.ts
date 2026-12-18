/**
 * The signed-in person, as the dashboard sees them.
 */
import { expect, test } from "vitest";
import { api } from "./_generated/api";
import { newBackend, signIn } from "./test.setup";

test("me is null when signed out", async () => {
  const t = newBackend();
  expect(await t.query(api.users.me, {})).toBeNull();
});

test("me includes Otto's user id, which analytics uses instead of Discord details", async () => {
  const t = newBackend();
  const { as, userId } = await signIn(t, { discordId: "42" });
  const me = await as.query(api.users.me, {});
  expect(me).toMatchObject({ id: userId, discordId: "42", username: "user42", name: "User 42" });
});
