/**
 * Dashboard access: which servers can the signed-in user manage?
 * Checks go to Discord with the bot token, never trusting the browser,
 * and are cached in `permissionCache` for the manager* builders to read.
 */
import { v } from "convex/values";
import {
  action,
  internalMutation,
  internalQuery,
  query,
  type ActionCtx,
} from "./_generated/server";
import { internal } from "./_generated/api";
import {
  DiscordApiError,
  fetchGuildResources,
  fetchMemberAccess,
} from "./lib/discord";
import {
  fail,
  getDashboardDiscordId,
  getGuild,
  managerAction,
  requireManager,
  vBotAuth,
  type Actor,
} from "./lib/functions";

export const managerActor = internalQuery({
  args: { guildId: v.string(), bot: v.optional(vBotAuth) },
  handler: async (ctx, { guildId, bot }): Promise<Actor> => {
    const { actor } = await requireManager(ctx, guildId, bot);
    return actor;
  },
});

type ViewerGuild = {
  guildId: string;
  name: string;
  iconUrl?: string;
  managerRoleIds: string[];
  publicLeaderboard: boolean;
};

export const viewerContext = internalQuery({
  args: {},
  handler: async (
    ctx,
  ): Promise<{ discordId: string | null; guilds: ViewerGuild[] }> => {
    const discordId = await getDashboardDiscordId(ctx);
    const guilds = await ctx.db.query("guilds").collect();
    return {
      discordId,
      guilds: guilds
        .filter((g) => g.active)
        .map((g) => ({
          guildId: g.guildId,
          name: g.name,
          iconUrl: g.iconUrl,
          managerRoleIds: g.managerRoleIds,
          publicLeaderboard: g.publicLeaderboard,
        })),
    };
  },
});

export const writePermission = internalMutation({
  args: {
    guildId: v.string(),
    discordId: v.string(),
    canManage: v.boolean(),
    isAdmin: v.boolean(),
  },
  handler: async (ctx, args) => {
    const existing = await ctx.db
      .query("permissionCache")
      .withIndex("by_guild_user", (q) =>
        q.eq("guildId", args.guildId).eq("discordId", args.discordId),
      )
      .unique();
    const row = { ...args, checkedAt: Date.now() };
    if (existing) await ctx.db.patch(existing._id, row);
    else await ctx.db.insert("permissionCache", row);
  },
});

async function checkGuild(
  ctx: ActionCtx,
  discordId: string,
  guild: { guildId: string; managerRoleIds: string[] },
): Promise<{ isMember: boolean; canManage: boolean; isAdmin: boolean }> {
  const access = await fetchMemberAccess(guild.guildId, discordId);
  const canManage =
    access.isMember &&
    (access.isAdmin ||
      access.roleIds.some((r) => guild.managerRoleIds.includes(r)));
  await ctx.runMutation(internal.access.writePermission, {
    guildId: guild.guildId,
    discordId,
    canManage,
    isAdmin: access.isAdmin,
  });
  return { isMember: access.isMember, canManage, isAdmin: access.isAdmin };
}

/** Servers the signed-in user is in, and whether they can manage each. */
export type ManagedGuild = {
  guildId: string;
  name: string;
  iconUrl?: string;
  canManage: boolean;
  isAdmin: boolean;
  publicLeaderboard: boolean;
};

export const myGuilds = action({
  args: {},
  handler: async (ctx): Promise<ManagedGuild[]> => {
    const { discordId, guilds } = await ctx.runQuery(
      internal.access.viewerContext,
      {},
    );
    if (!discordId) fail("UNAUTHENTICATED", "Sign in first.");
    const results = await Promise.all(
      guilds.map(async (guild) => {
        try {
          const access = await checkGuild(ctx, discordId, guild);
          return { ...guild, ...access };
        } catch (error) {
          // The bot is no longer in this server (it left while offline): skip it quietly.
          if (error instanceof DiscordApiError && error.status === 404) return null;
          console.error(`Permission check failed for ${guild.guildId}`, error);
          return null;
        }
      }),
    );
    return results
      .filter((g) => g !== null && g.isMember)
      .map((g) => ({
        guildId: g!.guildId,
        name: g!.name,
        iconUrl: g!.iconUrl,
        canManage: g!.canManage,
        isAdmin: g!.isAdmin,
        publicLeaderboard: g!.publicLeaderboard,
      }));
  },
});

/** Re-check one server. The dashboard calls this when a page opens. */
export const refreshGuild = action({
  args: { guildId: v.string() },
  handler: async (
    ctx,
    { guildId },
  ): Promise<{ isMember: boolean; canManage: boolean; isAdmin: boolean }> => {
    const { discordId, guilds } = await ctx.runQuery(
      internal.access.viewerContext,
      {},
    );
    if (!discordId) fail("UNAUTHENTICATED", "Sign in first.");
    const guild = guilds.find((g) => g.guildId === guildId);
    if (!guild) fail("NOT_FOUND", "The bot isn't in this server.");
    return await checkGuild(ctx, discordId, guild);
  },
});

/** Channels, roles and emoji for the dashboard pickers. */
export const guildResources = managerAction({
  args: {},
  handler: async (_ctx, { guildId }) => {
    return await fetchGuildResources(guildId);
  },
});

/**
 * Servers the signed-in user manages, from their last permission checks. Instant
 * and live, for the dashboard's server switcher; `myGuilds` refreshes it.
 */
export const managedGuilds = query({
  args: {},
  handler: async (ctx) => {
    const discordId = await getDashboardDiscordId(ctx);
    if (!discordId) return [];
    const rows = await ctx.db
      .query("permissionCache")
      .withIndex("by_user", (q) => q.eq("discordId", discordId))
      .collect();
    const guilds = await Promise.all(
      rows.filter((r) => r.canManage).map((r) => getGuild(ctx, r.guildId)),
    );
    return guilds
      .filter((g) => g !== null && g.active)
      .map((g) => ({ guildId: g!.guildId, name: g!.name, iconUrl: g!.iconUrl }))
      .sort((a, b) => a.name.localeCompare(b.name));
  },
});
