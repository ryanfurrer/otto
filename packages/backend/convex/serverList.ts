/**
 * The Discord servers a dashboard user manages, so the dashboard can offer to
 * add Otto to the ones it isn't in yet.
 *
 * Dashboard sign-in only asks Discord who you are, so the list comes from the
 * `guilds` scope, asked for in two places: every "add Otto" link
 * (`completeInstall`), and "Load my servers" for people who haven't added
 * Otto from the dashboard yet (`begin` + `complete`). Discord sends the
 * browser back to the dashboard's /discord/callback page, which hands the code
 * to the backend. The token is used once to read the list and then revoked.
 */
import { v } from "convex/values";
import { internal } from "./_generated/api";
import { internalMutation, internalQuery, mutation, query } from "./_generated/server";
import { action, reportError } from "./lib/reportError";
import { guildIconUrl } from "./lib/discord";
import { requireEnv } from "./lib/env";
import { fail, getDashboardDiscordId } from "./lib/functions";

/** A request has this long to come back from Discord. */
const REQUEST_TTL_MS = 10 * 60 * 1000;
const ADMINISTRATOR = 1n << 3n;
const MANAGE_GUILD = 1n << 5n;

/** Start: remember who asked, so the callback can't be replayed for someone else. */
export const begin = mutation({
  args: { state: v.string(), redirectUri: v.string() },
  handler: async (ctx, { state, redirectUri }) => {
    const discordId = await getDashboardDiscordId(ctx);
    if (!discordId) fail("UNAUTHENTICATED", "Sign in first.");
    if (state.length < 16 || state.length > 128) fail("INVALID", "Bad state.");
    const old = await ctx.db
      .query("serverListRequests")
      .withIndex("by_user", (q) => q.eq("discordId", discordId))
      .collect();
    for (const row of old) await ctx.db.delete(row._id);
    await ctx.db.insert("serverListRequests", { discordId, state, redirectUri, createdAt: Date.now() });
  },
});

export const claimRequest = internalMutation({
  args: { state: v.string() },
  handler: async (ctx, { state }) => {
    const request = await ctx.db
      .query("serverListRequests")
      .withIndex("by_state", (q) => q.eq("state", state))
      .unique();
    if (!request) return null;
    await ctx.db.delete(request._id);
    if (Date.now() - request.createdAt > REQUEST_TTL_MS) return null;
    return { discordId: request.discordId, redirectUri: request.redirectUri };
  },
});

export const viewer = internalQuery({
  args: {},
  handler: async (ctx) => await getDashboardDiscordId(ctx),
});

export const save = internalMutation({
  args: {
    discordId: v.string(),
    guilds: v.array(v.object({ id: v.string(), name: v.string(), iconUrl: v.optional(v.string()) })),
    memberGuildIds: v.array(v.string()),
  },
  handler: async (ctx, { discordId, guilds, memberGuildIds }) => {
    const existing = await ctx.db
      .query("serverLists")
      .withIndex("by_user", (q) => q.eq("discordId", discordId))
      .unique();
    const row = { discordId, guilds, memberGuildIds, fetchedAt: Date.now() };
    if (existing) await ctx.db.replace(existing._id, row);
    else await ctx.db.insert("serverLists", row);
  },
});

/** Finish "Show my servers": the signed-in user shared their list. */
export const complete = action({
  args: { code: v.string(), state: v.string() },
  handler: async (ctx, { code, state }): Promise<{ count: number }> => {
    const discordId = await ctx.runQuery(internal.serverList.viewer, {});
    if (!discordId) fail("UNAUTHENTICATED", "Sign in first.");
    const request = await ctx.runMutation(internal.serverList.claimRequest, { state });
    if (!request || request.discordId !== discordId) {
      fail("EXPIRED", "That request expired. Please try again.");
    }
    const list = await readServerList(code, request.redirectUri);
    // The browser could be signed in to a different Discord account than the dashboard.
    if (list.discordId !== discordId) {
      fail("WRONG_ACCOUNT", "Discord is signed in to a different account than this dashboard.");
    }
    await ctx.runMutation(internal.serverList.save, list);
    return { count: list.guilds.length };
  },
});

/**
 * After adding Otto: the install also asked to see the person's servers, so
 * their list is ready (and current) without a separate step. They may not be
 * signed in to the dashboard yet; the list is filed under the Discord account
 * the code belongs to, which Discord itself tells us.
 */
export const completeInstall = action({
  args: { code: v.string(), redirectUri: v.string() },
  handler: async (ctx, { code, redirectUri }): Promise<null> => {
    const list = await readServerList(code, redirectUri);
    await ctx.runMutation(internal.serverList.save, list);
    return null;
  },
});

/** Trade Discord's code for a token, read who it is and the servers they manage, then drop the token. */
async function readServerList(code: string, redirectUri: string) {
  const credentials = {
    client_id: requireEnv("AUTH_DISCORD_CLIENT_ID"),
    client_secret: requireEnv("AUTH_DISCORD_CLIENT_SECRET"),
  };
  const tokenResponse = await fetch("https://discord.com/api/v10/oauth2/token", {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({ grant_type: "authorization_code", code, redirect_uri: redirectUri, ...credentials }),
  });
  if (!tokenResponse.ok) {
    await reportError("Discord token exchange failed", new Error(`Discord said ${tokenResponse.status}`), {
      body: await tokenResponse.text(),
    });
    fail("DISCORD", "Discord didn't accept that. Please try again.");
  }
  const { access_token, scope } = (await tokenResponse.json()) as { access_token: string; scope?: string };
  if (!scope?.split(" ").includes("guilds")) fail("DISCORD", "Discord didn't share the server list.");

  try {
    const get = async <T>(path: string) => {
      const response = await fetch(`https://discord.com/api/v10${path}`, {
        headers: { Authorization: `Bearer ${access_token}` },
      });
      if (!response.ok) fail("DISCORD", `Discord returned an error (${response.status}).`);
      return (await response.json()) as T;
    };
    const me = await get<{ id: string }>("/users/@me");
    const guilds = await get<{ id: string; name: string; icon: string | null; owner: boolean; permissions: string }[]>(
      "/users/@me/guilds",
    );
    return {
      discordId: me.id,
      memberGuildIds: guilds.map((g) => g.id),
      guilds: guilds
        .filter((g) => {
          const permissions = BigInt(g.permissions);
          return g.owner || (permissions & ADMINISTRATOR) !== 0n || (permissions & MANAGE_GUILD) !== 0n;
        })
        .map((g) => ({ id: g.id, name: g.name, iconUrl: guildIconUrl(g.id, g.icon) })),
    };
  } finally {
    // Best effort: the token isn't needed again.
    await fetch("https://discord.com/api/v10/oauth2/token/revoke", {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({ token: access_token, token_type_hint: "access_token", ...credentials }),
    }).catch(() => {});
  }
}

/** Servers you manage that Otto isn't in yet. null until you've shared your list. */
export const addable = query({
  args: {},
  handler: async (ctx) => {
    const discordId = await getDashboardDiscordId(ctx);
    if (!discordId) return null;
    const list = await ctx.db
      .query("serverLists")
      .withIndex("by_user", (q) => q.eq("discordId", discordId))
      .unique();
    if (!list) return null;
    const guilds = [];
    for (const guild of list.guilds) {
      const joined = await ctx.db
        .query("guilds")
        .withIndex("by_guildId", (q) => q.eq("guildId", guild.id))
        .unique();
      if (!joined?.active) guilds.push(guild);
    }
    guilds.sort((a, b) => a.name.localeCompare(b.name));
    return { fetchedAt: list.fetchedAt, guilds };
  },
});
