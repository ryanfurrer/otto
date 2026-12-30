/**
 * Shared test helpers. Files with more than one dot in their name (like this
 * one and every *.test.ts) are skipped by `convex deploy`, so none of this
 * ships to a deployment.
 */
import { convexTest } from "convex-test";
import { registerCore, sessionIdentity } from "@convex-dev/auth/test";
import { components } from "./_generated/api";
import schema from "./schema";

/** Every function module, so convex-test can run them. */
export const modules = import.meta.glob("./**/*.*s");

/** A fresh in-memory backend with the app's schema. Each test gets its own. */
export function newBackend() {
  const t = convexTest(schema, modules);
  // Convex Auth keeps sessions in its own component.
  registerCore(t);
  return t;
}

type Backend = ReturnType<typeof newBackend>;

/**
 * A dashboard user, as Convex Auth would create on first Discord sign-in, and
 * a client signed in as them through a real Convex Auth session.
 */
export async function signIn(
  t: Backend,
  fields: { discordId?: string; timezone?: string } = {},
) {
  const discordId = fields.discordId ?? "1000";
  const userId = await t.run((ctx) =>
    ctx.db.insert("users", {
      discordId,
      username: `user${discordId}`,
      name: `User ${discordId}`,
      avatarUrl: "",
      ...(fields.timezone ? { timezone: fields.timezone } : {}),
    }),
  );
  const tokens = await t.run((ctx) =>
    ctx.runMutation(components.auth.public._internal_dangerous_signIn, {
      claims: { method: "discord", profile: {} },
      componentPath: "authDiscord",
      userId,
      accessTokenTtlSeconds: 3600,
      refreshInactivityTimeoutSeconds: 30 * 24 * 3600,
      sessionMaxLifetimeSeconds: 30 * 24 * 3600,
    }),
  );
  const as = t.withIdentity(sessionIdentity(tokens));
  return { userId, discordId, as };
}

/** A server Otto has joined. */
export async function addGuild(t: Backend, guildId = "g1") {
  await t.run((ctx) =>
    ctx.db.insert("guilds", {
      guildId,
      name: "Test Server",
      active: true,
      timezone: "America/Chicago",
      weekStart: "monday",
      managerRoleIds: ["role-managers"],
      joinedAt: 0,
    }),
  );
  return guildId;
}

/** The same, in a server that turned AI features on. */
export async function addGuildWithAi(t: Backend, guildId = "g1") {
  await addGuild(t, guildId);
  await t.run(async (ctx) => {
    const guild = await ctx.db
      .query("guilds")
      .withIndex("by_guildId", (q) => q.eq("guildId", guildId))
      .unique();
    await ctx.db.patch(guild!._id, { aiFeatures: true });
  });
  return guildId;
}
