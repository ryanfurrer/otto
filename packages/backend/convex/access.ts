/**
 * Dashboard access: which servers can the signed-in user manage?
 * Checks go to Discord with the bot token, never trusting the browser,
 * and are cached in `permissionCache` for the manager* builders to read.
 */
import { v } from "convex/values";
import { getAuthUserId } from "@convex-dev/auth/server";
import {
  internalMutation,
  internalQuery,
  query,
  type ActionCtx,
} from "./_generated/server";
import { action, reportError } from "./lib/reportError";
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
import { favoritesFirst } from "./lib/favorites";
import { catchUpNotices, forgetUserNotices } from "./lib/noticeCenter";
import { NOTICE_MANAGER_FRESH_MS } from "./lib/notifications";
import { leaderboardVisibility, type LeaderboardVisibility } from "./lib/visibility";

/** A shared server list this recent narrows down which servers to check. */
const SERVER_LIST_TTL_MS = 7 * 24 * 60 * 60 * 1000;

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
  leaderboardVisibility: LeaderboardVisibility;
};

export const viewerContext = internalQuery({
  args: {},
  handler: async (
    ctx,
  ): Promise<{ discordId: string | null; guilds: ViewerGuild[]; memberGuildIds: string[] | null }> => {
    const discordId = await getDashboardDiscordId(ctx);
    const guilds = await ctx.db.query("guilds").collect();
    // The servers they're in, from the list they last shared with the dashboard
    // plus servers already confirmed. Null means check every server Otto is in.
    let memberGuildIds: string[] | null = null;
    if (discordId) {
      const list = await ctx.db
        .query("serverLists")
        .withIndex("by_user", (q) => q.eq("discordId", discordId))
        .unique();
      if (list?.memberGuildIds && Date.now() - list.fetchedAt < SERVER_LIST_TTL_MS) {
        const known = await ctx.db
          .query("permissionCache")
          .withIndex("by_user", (q) => q.eq("discordId", discordId))
          .collect();
        memberGuildIds = [
          ...new Set([
            ...list.memberGuildIds,
            ...known.filter((r) => r.isMember || r.canManage).map((r) => r.guildId),
          ]),
        ];
      }
    }
    return {
      discordId,
      memberGuildIds,
      guilds: guilds
        .filter((g) => g.active)
        .map((g) => ({
          guildId: g.guildId,
          name: g.name,
          iconUrl: g.iconUrl,
          managerRoleIds: g.managerRoleIds,
          leaderboardVisibility: leaderboardVisibility(g),
        })),
    };
  },
});

export const writePermission = internalMutation({
  args: {
    guildId: v.string(),
    discordId: v.string(),
    isMember: v.boolean(),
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
    const now = Date.now();
    const row = { ...args, checkedAt: now };
    if (existing) await ctx.db.patch(existing._id, row);
    else await ctx.db.insert("permissionCache", row);
    // No longer a manager here: this server's notifications leave their bell.
    if (existing?.canManage && !args.canManage) await forgetUserNotices(ctx, args.discordId, args.guildId);
    // A manager who's new here, or back after a while: show them what's still broken.
    if (args.canManage && (!existing?.canManage || now - existing.checkedAt > NOTICE_MANAGER_FRESH_MS)) {
      await catchUpNotices(ctx, args.discordId, args.guildId);
    }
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
    isMember: access.isMember,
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
  leaderboardVisibility: LeaderboardVisibility;
};

export const myGuilds = action({
  args: {},
  handler: async (ctx): Promise<ManagedGuild[]> => {
    const { discordId, guilds, memberGuildIds } = await ctx.runQuery(
      internal.access.viewerContext,
      {},
    );
    if (!discordId) fail("UNAUTHENTICATED", "Sign in first.");
    // With their server list, only servers they're in need a Discord check.
    const candidates = memberGuildIds
      ? guilds.filter((g) => memberGuildIds.includes(g.guildId))
      : guilds;
    const results = await Promise.all(
      candidates.map(async (guild) => {
        try {
          const access = await checkGuild(ctx, discordId, guild);
          return { ...guild, ...access };
        } catch (error) {
          // The bot is no longer in this server (it left while offline): skip it quietly.
          if (error instanceof DiscordApiError && error.status === 404) return null;
          await reportError("Permission check failed", error, { guildId: guild.guildId });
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
        leaderboardVisibility: g!.leaderboardVisibility,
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
    if (!guild) fail("NOT_FOUND", "Otto isn't in this server.");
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

/**
 * Every server the signed-in user is in, from their last permission checks,
 * for the server switcher's Manage and Member groups. `hubOpen` says whether
 * they can open its Server Hub (managers-only boards are closed to members).
 * `myGuilds` refreshes it.
 */
export const myServers = query({
  args: {},
  handler: async (ctx) => {
    const userId = await getAuthUserId(ctx);
    const user = userId === null ? null : await ctx.db.get(userId);
    if (!user) return [];
    const discordId = user.discordId;
    const rows = await ctx.db
      .query("permissionCache")
      .withIndex("by_user", (q) => q.eq("discordId", discordId))
      .collect();
    const servers = await Promise.all(
      rows
        // Older rows don't record membership, but managers are always members.
        .filter((r) => r.isMember ?? r.canManage)
        .map(async (r) => {
          const guild = await getGuild(ctx, r.guildId);
          if (!guild?.active) return null;
          return {
            guildId: guild.guildId,
            name: guild.name,
            iconUrl: guild.iconUrl,
            canManage: r.canManage,
            hubOpen: leaderboardVisibility(guild) !== "managers" || r.canManage,
          };
        }),
    );
    return favoritesFirst(
      servers.filter((s) => s !== null),
      user.favoriteGuildIds,
    );
  },
});

/**
 * Where admin mode opens: the server they last managed if they still can,
 * else the first server they manage (by name). `checked` is false when there
 * are no permission checks on file yet, so the page should run `myGuilds` and
 * look again before giving up.
 */
export const manageHome = query({
  args: {},
  handler: async (ctx) => {
    const userId = await getAuthUserId(ctx);
    const user = userId === null ? null : await ctx.db.get(userId);
    if (!user) return null;
    const rows = await ctx.db
      .query("permissionCache")
      .withIndex("by_user", (q) => q.eq("discordId", user.discordId))
      .collect();
    const managed: { guildId: string; name: string }[] = [];
    for (const r of rows) {
      if (!r.canManage) continue;
      const guild = await getGuild(ctx, r.guildId);
      if (guild?.active) managed.push({ guildId: guild.guildId, name: guild.name });
    }
    const last = managed.find((g) => g.guildId === user.lastGuildId);
    const first = managed.sort((a, b) => a.name.localeCompare(b.name))[0];
    return { checked: rows.length > 0, guildId: (last ?? first)?.guildId ?? null };
  },
});

/**
 * Servers whose leaderboards the signed-in user can open, from their last
 * permission checks, for the leaderboard page's server switcher. Servers set to
 * "managers only" are listed only where they manage. `myGuilds` refreshes it.
 */
export const myLeaderboards = query({
  args: {},
  handler: async (ctx) => {
    const discordId = await getDashboardDiscordId(ctx);
    if (!discordId) return [];
    const rows = await ctx.db
      .query("permissionCache")
      .withIndex("by_user", (q) => q.eq("discordId", discordId))
      .collect();
    const servers = await Promise.all(
      rows
        // Older rows don't record membership, but managers are always members.
        .filter((r) => r.isMember ?? r.canManage)
        .map(async (r) => {
          const guild = await getGuild(ctx, r.guildId);
          if (!guild?.active) return null;
          if (leaderboardVisibility(guild) === "managers" && !r.canManage) return null;
          return { guildId: guild.guildId, name: guild.name, iconUrl: guild.iconUrl, canManage: r.canManage };
        }),
    );
    return servers
      .filter((s) => s !== null)
      .sort((a, b) => a.name.localeCompare(b.name));
  },
});
