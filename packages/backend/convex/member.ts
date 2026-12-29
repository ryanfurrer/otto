/**
 * The member area: someone's own side of the dashboard. Their servers and
 * where they rank, their saved messages (saved.ts), and personal settings that
 * apply in every server.
 */
import { v } from "convex/values";
import { getAuthUserId } from "@convex-dev/auth/server";
import { internal } from "./_generated/api";
import { internalMutation, mutation, query } from "./_generated/server";
import { standingOn } from "./lib/boards";
import { fail, getGuild } from "./lib/functions";
import { favoritesFirst, FAVORITES_MAX } from "./lib/favorites";
import { bucketForDate, bucketLabel, isValidTimezone, localDate, vPeriod } from "./lib/periods";
import { leaderboardVisibility } from "./lib/visibility";
import { reminderPrefsFor, saveReminderPrefs } from "./reminders";
import { vMode, vReminderConfirm, vReminderDeliver, vTheme } from "./schema";
import { trackerKind } from "./trackers";

export const settings = query({
  args: {},
  handler: async (ctx) => {
    const userId = await getAuthUserId(ctx);
    const user = userId === null ? null : await ctx.db.get(userId);
    if (!user) return null;
    const reminders = await reminderPrefsFor(ctx, user.discordId);
    return {
      timezone: user.timezone ?? null,
      /** "device" when Otto filled it in from their browser, so the page can say so. */
      timezoneSource: user.timezoneSource ?? (user.timezone ? "chosen" : null),
      hideFromLeaderboards: user.hideFromLeaderboards ?? false,
      reminderDeliver: reminders.deliver,
      reminderConfirm: reminders.confirm,
      privateReminders: reminders.private,
    };
  },
});

export const updateSettings = mutation({
  args: {
    /** An IANA timezone, or null to use each server's. */
    timezone: v.optional(v.union(v.string(), v.null())),
    hideFromLeaderboards: v.optional(v.boolean()),
    reminderDeliver: v.optional(vReminderDeliver),
    reminderConfirm: v.optional(vReminderConfirm),
    privateReminders: v.optional(v.boolean()),
  },
  handler: async (ctx, { timezone, hideFromLeaderboards, reminderDeliver, reminderConfirm, privateReminders }) => {
    const userId = await getAuthUserId(ctx);
    const user = userId === null ? null : await ctx.db.get(userId);
    if (!user) fail("UNAUTHENTICATED", "Sign in first.");
    const reminderChanges = {
      ...(reminderDeliver !== undefined ? { deliver: reminderDeliver } : {}),
      ...(reminderConfirm !== undefined ? { confirm: reminderConfirm } : {}),
      ...(privateReminders !== undefined ? { private: privateReminders } : {}),
    };
    // Reminder settings live by Discord id, so /remind settings sees the same ones.
    if (Object.keys(reminderChanges).length > 0) await saveReminderPrefs(ctx, user.discordId, reminderChanges);
    if (typeof timezone === "string" && !isValidTimezone(timezone)) {
      fail("INVALID", `"${timezone}" isn't a valid timezone. Try one like America/Chicago.`);
    }
    await ctx.db.patch(user._id, {
      ...(timezone !== undefined
        ? { timezone: timezone ?? undefined, timezoneSource: timezone === null ? "servers" : "chosen" }
        : {}),
      ...(hideFromLeaderboards !== undefined ? { hideFromLeaderboards } : {}),
    });
  },
});

/** The servers they starred, for lists the dashboard sorts itself (like /servers). */
export const favorites = query({
  args: {},
  handler: async (ctx) => {
    const userId = await getAuthUserId(ctx);
    const user = userId === null ? null : await ctx.db.get(userId);
    return user?.favoriteGuildIds ?? [];
  },
});

/** Star or unstar a server. */
export const setFavorite = mutation({
  args: { guildId: v.string(), favorite: v.boolean() },
  handler: async (ctx, { guildId, favorite }) => {
    const userId = await getAuthUserId(ctx);
    const user = userId === null ? null : await ctx.db.get(userId);
    if (!user) fail("UNAUTHENTICATED", "Sign in first.");
    const current = user.favoriteGuildIds ?? [];
    if (favorite === current.includes(guildId)) return;
    if (favorite && current.length >= FAVORITES_MAX) {
      fail("LIMIT", `You can favorite up to ${FAVORITES_MAX} servers. Remove one first.`);
    }
    await ctx.db.patch(user._id, {
      favoriteGuildIds: favorite ? [...current, guildId] : current.filter((id) => id !== guildId),
    });
  },
});

/** Users looked at per run when dropping favorites. The next run picks up where this one stopped. */
export const FAVORITES_BATCH = 200;

/**
 * Take servers Otto isn't in off everyone's favorites. Favorites are kept on each user, so this walks the
 * users table a batch at a time, scheduling itself for the next batch.
 *
 * With `guildId` (Otto just left that server), only that server is dropped, and only while Otto is still
 * out of it. Without it, it's the one-time cleanup: every favorite whose server is gone or inactive is
 * dropped. Run that once from the Convex dashboard: `member:dropLeftFavorites` with `{}`.
 */
export const dropLeftFavorites = internalMutation({
  args: { guildId: v.optional(v.string()), cursor: v.optional(v.union(v.string(), v.null())) },
  handler: async (ctx, { guildId, cursor }) => {
    const left = new Map<string, boolean>();
    const hasLeft = async (id: string) => {
      let gone = left.get(id);
      if (gone === undefined) {
        gone = !(await getGuild(ctx, id))?.active;
        left.set(id, gone);
      }
      return gone;
    };
    // Otto came back before this got to run: keep everyone's favorite.
    if (guildId !== undefined && !(await hasLeft(guildId))) return;

    const page = await ctx.db.query("users").paginate({ cursor: cursor ?? null, numItems: FAVORITES_BATCH });
    for (const user of page.page) {
      const favorites = user.favoriteGuildIds ?? [];
      const kept = [];
      for (const id of favorites) {
        const drop = guildId === undefined ? await hasLeft(id) : id === guildId;
        if (!drop) kept.push(id);
      }
      if (kept.length !== favorites.length) await ctx.db.patch(user._id, { favoriteGuildIds: kept });
    }
    if (!page.isDone) {
      await ctx.scheduler.runAfter(0, internal.member.dropLeftFavorites, { guildId, cursor: page.continueCursor });
    }
  },
});

/**
 * Fill in their timezone from their browser, the first time they use the dashboard,
 * so reminders don't fall back to each server's timezone. Does nothing once they've
 * set one or chosen each server's. Returns the timezone when it filled it in.
 */
export const adoptDeviceTimezone = mutation({
  args: { timezone: v.string() },
  handler: async (ctx, { timezone }) => {
    const userId = await getAuthUserId(ctx);
    if (userId === null || !isValidTimezone(timezone)) return null;
    const user = await ctx.db.get(userId);
    if (!user || user.timezone !== undefined || user.timezoneSource !== undefined) return null;
    await ctx.db.patch(userId, { timezone, timezoneSource: "device" });
    return timezone;
  },
});

/** Their saved theme. Null when signed out; `theme` is null when they've never picked one. */
export const theme = query({
  args: {},
  handler: async (ctx) => {
    const userId = await getAuthUserId(ctx);
    const user = userId === null ? null : await ctx.db.get(userId);
    if (!user) return null;
    return { theme: user.theme ?? null };
  },
});

/** Save their theme to their account, so it follows them to other devices. */
export const setTheme = mutation({
  args: { theme: vTheme },
  handler: async (ctx, { theme }) => {
    const userId = await getAuthUserId(ctx);
    if (userId === null) return;
    const user = await ctx.db.get(userId);
    if (user && user.theme !== theme) await ctx.db.patch(userId, { theme });
  },
});

/** Remember which mode they're in, so they land there next time. */
export const setMode = mutation({
  args: { mode: vMode },
  handler: async (ctx, { mode }) => {
    const userId = await getAuthUserId(ctx);
    if (userId === null) return;
    const user = await ctx.db.get(userId);
    if (user && user.mode !== mode) await ctx.db.patch(userId, { mode });
  },
});

/** Remember the server they're managing, so admin mode opens on it next time. */
export const setLastGuild = mutation({
  args: { guildId: v.string() },
  handler: async (ctx, { guildId }) => {
    const userId = await getAuthUserId(ctx);
    if (userId === null) return;
    const user = await ctx.db.get(userId);
    if (user && user.lastGuildId !== guildId) await ctx.db.patch(userId, { lastGuildId: guildId });
  },
});

/**
 * The member home page: every server they're in (from their last Discord
 * checks) and their rank on each of its leaderboards for one period. Servers
 * whose leaderboards are for managers only list no ranks unless they manage it.
 */
export const home = query({
  args: { period: vPeriod },
  handler: async (ctx, { period }) => {
    const userId = await getAuthUserId(ctx);
    const user = userId === null ? null : await ctx.db.get(userId);
    if (!user) return null;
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
          const visibility = leaderboardVisibility(guild);
          const canSee = visibility !== "managers" || r.canManage;
          const base = {
            guildId: guild.guildId,
            name: guild.name,
            iconUrl: guild.iconUrl,
            canManage: r.canManage,
            hubOpen: canSee,
          };
          if (!canSee) return { ...base, label: null, boards: [] };

          const bucket = bucketForDate(period, localDate(Date.now(), guild.timezone), guild.weekStart);
          const trackers = (
            await ctx.db
              .query("trackers")
              .withIndex("by_guild", (q) => q.eq("guildId", guild.guildId))
              .collect()
          ).filter((t) => t.enabled);
          const boards = await Promise.all(
            trackers.map(async (t) => ({
              tracker: {
                key: t.key,
                name: t.name,
                kind: trackerKind(t),
                emojiDisplay: t.emojiDisplay,
                emojiImageUrl: t.emojiImageUrl,
              },
              ...(await standingOn(ctx, t._id, period, bucket, discordId)),
            })),
          );
          return { ...base, label: bucketLabel(period, bucket), boards };
        }),
    );
    return {
      hidden: user.hideFromLeaderboards ?? false,
      servers: favoritesFirst(
        servers.filter((s) => s !== null) as NonNullable<(typeof servers)[number]>[],
        user.favoriteGuildIds,
      ),
    };
  },
});
