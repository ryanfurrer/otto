/**
 * Leaderboard reads. Readable by the bot, by bot managers on the dashboard,
 * and by anyone at all when the guild's public leaderboard is on.
 */
import { v } from "convex/values";
import { query, type QueryCtx } from "./_generated/server";
import type { Doc } from "./_generated/dataModel";
import { assertBotSecret, fail, getGuild, resolveActor } from "./lib/functions";
import {
  PERIODS,
  bucketForDate,
  bucketLabel,
  localDate,
  parseDate,
  vPeriod,
  type Period,
} from "./lib/periods";
import { publicTracker } from "./trackers";

async function requireViewer(
  ctx: QueryCtx,
  guildId: string,
  botSecret: string | undefined,
) {
  const guild = await getGuild(ctx, guildId);
  if (!guild) fail("NOT_FOUND", "Server not found.");
  if (botSecret !== undefined) {
    assertBotSecret(botSecret);
    return guild;
  }
  if (guild.publicLeaderboard) return guild;
  const actor = await resolveActor(ctx, guild, undefined);
  if (!actor?.canManage) fail("FORBIDDEN", "This leaderboard isn't public.");
  return guild;
}

async function findTracker(
  ctx: QueryCtx,
  guildId: string,
  tracker: string,
) {
  const byKey = await ctx.db
    .query("trackers")
    .withIndex("by_guild_key", (q) => q.eq("guildId", guildId).eq("key", tracker))
    .unique();
  if (byKey) return byKey;
  const id = ctx.db.normalizeId("trackers", tracker);
  const byId = id ? await ctx.db.get(id) : null;
  if (byId && byId.guildId === guildId) return byId;
  return null;
}

function resolveBucket(guild: Doc<"guilds">, period: Period, date: string | undefined) {
  const day = date ? parseDate(date) : localDate(Date.now(), guild.timezone);
  if (!day) fail("INVALID", "Dates look like 2026, 2026-12 or 2026-12-14.");
  return bucketForDate(period, day, guild.weekStart);
}

async function profilesFor(ctx: QueryCtx, userIds: string[]) {
  const rows = await Promise.all(
    userIds.map((userId) =>
      ctx.db
        .query("discordUsers")
        .withIndex("by_userId", (q) => q.eq("userId", userId))
        .unique(),
    ),
  );
  return new Map(rows.filter((r) => r !== null).map((r) => [r!.userId, r!]));
}

/** The guild's public face: name and trackers, if its leaderboard is public. */
export const publicGuild = query({
  args: { guildId: v.string() },
  handler: async (ctx, { guildId }) => {
    const guild = await getGuild(ctx, guildId);
    if (!guild || !guild.publicLeaderboard) return null;
    const trackers = await ctx.db
      .query("trackers")
      .withIndex("by_guild", (q) => q.eq("guildId", guildId))
      .collect();
    return {
      guildId,
      name: guild.name,
      iconUrl: guild.iconUrl,
      timezone: guild.timezone,
      weekStart: guild.weekStart,
      trackers: trackers.filter((t) => t.enabled).map(publicTracker),
    };
  },
});

export const get = query({
  args: {
    guildId: v.string(),
    /** Tracker key (e.g. "kudos") or id. */
    tracker: v.string(),
    period: vPeriod,
    /** Any date inside the wanted period: "2025", "2025-11" or "2025-11-03". Defaults to today. */
    date: v.optional(v.string()),
    limit: v.optional(v.number()),
    botSecret: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    const guild = await requireViewer(ctx, args.guildId, args.botSecret);
    const tracker = await findTracker(ctx, args.guildId, args.tracker);
    if (!tracker) fail("NOT_FOUND", `No tracker called "${args.tracker}".`);
    const bucket = resolveBucket(guild, args.period, args.date);
    const limit = Math.min(Math.max(args.limit ?? 10, 1), 100);

    const rows = await ctx.db
      .query("trackerTotals")
      .withIndex("by_board", (q) =>
        q.eq("trackerId", tracker._id).eq("period", args.period).eq("bucket", bucket),
      )
      .order("desc")
      .take(limit);
    const profiles = await profilesFor(ctx, rows.map((r) => r.userId));

    let rank = 0;
    let previous: number | null = null;
    const entries = rows.map((row, index) => {
      if (row.count !== previous) rank = index + 1;
      previous = row.count;
      const profile = profiles.get(row.userId);
      return {
        rank,
        userId: row.userId,
        count: row.count,
        displayName: profile?.displayName ?? "Unknown user",
        username: profile?.username,
        avatarUrl: profile?.avatarUrl,
      };
    });

    return {
      tracker: publicTracker(tracker),
      period: args.period,
      bucket,
      label: bucketLabel(args.period, bucket),
      publicLeaderboard: guild.publicLeaderboard,
      entries,
    };
  },
});

/** One member's counts for every tracker in every current period. */
export const userStats = query({
  args: {
    guildId: v.string(),
    userId: v.string(),
    botSecret: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    const guild = await requireViewer(ctx, args.guildId, args.botSecret);
    const trackers = (
      await ctx.db
        .query("trackers")
        .withIndex("by_guild", (q) => q.eq("guildId", args.guildId))
        .collect()
    ).filter((t) => t.enabled);
    const today = localDate(Date.now(), guild.timezone);

    const stats = await Promise.all(
      trackers.map(async (tracker) => {
        const counts = {} as Record<Period, number>;
        for (const period of PERIODS) {
          const bucket = bucketForDate(period, today, guild.weekStart);
          const row = await ctx.db
            .query("trackerTotals")
            .withIndex("by_board_user", (q) =>
              q
                .eq("trackerId", tracker._id)
                .eq("period", period)
                .eq("bucket", bucket)
                .eq("userId", args.userId),
            )
            .unique();
          counts[period] = row?.count ?? 0;
        }
        return { tracker: publicTracker(tracker), counts };
      }),
    );
    const profile = (await profilesFor(ctx, [args.userId])).get(args.userId);
    return {
      userId: args.userId,
      displayName: profile?.displayName,
      avatarUrl: profile?.avatarUrl,
      stats,
    };
  },
});
