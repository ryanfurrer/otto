/**
 * Emoji stats: how often each reaction is used in a server. Otto counts every
 * reaction per emoji per server, in the same day/week/month/year/all-time
 * buckets as trackers, with no record of who reacted or on which message.
 * Reactions taken off aren't subtracted; this is "how often it was used".
 *
 * Counting happens in lib/emojiStats.ts, called from trackers.recordReaction.
 * Shown as "Most-used reactions" on the Server Hub (to whoever can see the
 * server's leaderboards) and on the manage dashboard's overview.
 */
import { v } from "convex/values";
import type { Doc } from "./_generated/dataModel";
import { query, type QueryCtx } from "./_generated/server";
import { getGuild, managerQuery } from "./lib/functions";
import { bucketForDate, bucketLabel, localDate, vPeriod, type Period } from "./lib/periods";
import { viewerAccess } from "./leaderboards";

const TOP_MAX = 10;

async function topFor(ctx: QueryCtx, guild: Doc<"guilds">, period: Period, limit: number) {
  const bucket = bucketForDate(period, localDate(Date.now(), guild.timezone), guild.weekStart);
  const rows = await ctx.db
    .query("emojiTotals")
    .withIndex("by_board", (q) => q.eq("guildId", guild.guildId).eq("period", period).eq("bucket", bucket))
    .order("desc")
    .take(Math.min(Math.max(limit, 1), TOP_MAX));
  const emojis = await Promise.all(
    rows.map(async (row) => {
      const info = /^\d+$/.test(row.emoji)
        ? await ctx.db
            .query("emojiInfo")
            .withIndex("by_emoji", (q) => q.eq("emoji", row.emoji))
            .unique()
        : null;
      return {
        emoji: row.emoji,
        display: info?.display ?? row.emoji,
        imageUrl: info?.imageUrl,
        count: row.count,
      };
    }),
  );
  return { period, label: bucketLabel(period, bucket), emojis };
}

/** For the Server Hub: anyone who can see the server's leaderboards. Null if they can't. */
export const top = query({
  args: { guildId: v.string(), period: vPeriod, limit: v.optional(v.number()) },
  handler: async (ctx, { guildId, period, limit }) => {
    const guild = await getGuild(ctx, guildId);
    if (!guild?.active) return null;
    const { access } = await viewerAccess(ctx, guild);
    if (access !== "ok") return null;
    return await topFor(ctx, guild, period, limit ?? 5);
  },
});

/** For the manage dashboard's overview. */
export const topForManager = managerQuery({
  args: { period: vPeriod, limit: v.optional(v.number()) },
  handler: async (ctx, { period, limit }) => await topFor(ctx, ctx.guild, period, limit ?? 5),
});
