/**
 * What Otto does in a server, for /help and "@Otto help". Only features that
 * are set up show, so members see what this server actually uses.
 */
import { v } from "convex/values";
import { aiSettings } from "./lib/aiFeatures";
import { botQuery, getGuild, vBotAuth } from "./lib/functions";
import { trackerEmojis, trackerKind, trackerPhrases } from "./trackers";
import { shownMatchups } from "./lib/matchups";
import { noneIfBroken } from "./lib/noneIfBroken";
import { leaderboardVisibility } from "./lib/visibility";

export const forGuild = botQuery({
  args: {
    guildId: v.string(),
    /** Whoever asked, to decide whether to offer the admin commands. */
    member: v.optional(v.object({ isAdmin: vBotAuth.fields.isAdmin, roleIds: vBotAuth.fields.roleIds })),
  },
  handler: async (ctx, { guildId, member }) => {
    const guild = await getGuild(ctx, guildId);
    if (!guild?.active) return null;

    const trackers = (
      await ctx.db
        .query("trackers")
        .withIndex("by_guild", (q) => q.eq("guildId", guildId))
        .collect()
    )
      .filter((t) => t.enabled)
      .sort((a, b) => a.createdAt - b.createdAt)
      .map((t) => ({
        key: t.key,
        name: t.name,
        description: t.description,
        kind: trackerKind(t),
        emojiDisplay: t.emojiDisplay,
        /** Reaction trackers: every emoji that counts, the main one first. */
        emojis: trackerEmojis(t).map((e) => e.emojiDisplay),
        phrases: trackerPhrases(t),
        pattern: t.pattern ?? null,
        restricted: t.access === "roles",
      }));

    const alerts = await ctx.db
      .query("streamSubscriptions")
      .withIndex("by_guild", (q) => q.eq("guildId", guildId))
      .collect();
    const schedules = (
      await ctx.db
        .query("summarySchedules")
        .withIndex("by_guild", (q) => q.eq("guildId", guildId))
        .collect()
    ).filter((s) => s.enabled);

    const canManage = member
      ? member.isAdmin || member.roleIds.some((r) => guild.managerRoleIds.includes(r))
      : false;

    return {
      name: guild.name,
      trackers,
      matchups: await noneIfBroken("matchups", async () =>
        (await shownMatchups(ctx, guildId)).map(({ matchup, first, second }) => ({
          key: matchup.key,
          name: matchup.name,
          emojiDisplay: matchup.emojiDisplay,
          first: `${first.emojiDisplay} ${first.name}`,
          second: `${second.emojiDisplay} ${second.name}`,
        })),
      ),
      alertCount: alerts.length,
      summaries: aiSettings(guild).summaries,
      personalActions: guild.personalActions ?? true,
      scheduledSummaries: schedules.length,
      leaderboardVisibility: leaderboardVisibility(guild),
      canManage,
    };
  },
});
