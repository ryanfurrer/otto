/**
 * Posts a tracker's announcement when a reaction counts (see lib/announce.ts).
 * Scheduled by `trackers.recordReaction` for reactions that actually counted
 * (never for past messages counted by a backfill), and by
 * `trackers.removeReaction` when someone takes theirs back. Mods clearing a
 * message's reactions don't announce anything.
 */
import { v } from "convex/values";
import { internal } from "./_generated/api";
import { internalAction, internalMutation, internalQuery } from "./_generated/server";
import { DEFAULT_RESCIND_TEMPLATE, ordinal, renderAnnouncement } from "./lib/announce";
import { DiscordApiError, discordRequest, postMessage } from "./lib/discord";

export const context = internalQuery({
  args: { trackerId: v.id("trackers"), targetId: v.string() },
  handler: async (ctx, { trackerId, targetId }) => {
    const tracker = await ctx.db.get(trackerId);
    if (!tracker?.announce || !tracker.enabled) return null;
    const total = await ctx.db
      .query("trackerTotals")
      .withIndex("by_board_user", (q) =>
        q.eq("trackerId", trackerId).eq("period", "all").eq("bucket", "all").eq("userId", targetId),
      )
      .unique();
    return { tracker, count: total?.count ?? 0 };
  },
});

/** Records why posting failed, or clears it once one works. Only writes when it changes. */
export const setError = internalMutation({
  args: { trackerId: v.id("trackers"), error: v.optional(v.string()) },
  handler: async (ctx, { trackerId, error }) => {
    const tracker = await ctx.db.get(trackerId);
    if (tracker && tracker.announceError !== error) await ctx.db.patch(trackerId, { announceError: error });
  },
});

export const send = internalAction({
  args: {
    trackerId: v.id("trackers"),
    guildId: v.string(),
    channelId: v.string(),
    messageId: v.string(),
    reactorId: v.string(),
    targetId: v.string(),
    /** "rescind": the reactor took their reaction back. Default: it counted. */
    kind: v.optional(v.union(v.literal("count"), v.literal("rescind"))),
  },
  handler: async (ctx, args) => {
    const data = await ctx.runQuery(internal.announcements.context, {
      trackerId: args.trackerId,
      targetId: args.targetId,
    });
    if (!data) return;
    const { tracker, count } = data;
    const announce = tracker.announce!;

    const template =
      args.kind === "rescind" ? (announce.rescindTemplate ?? DEFAULT_RESCIND_TEMPLATE) : announce.template;
    const content = renderAnnouncement(template, {
      emoji: tracker.emojiDisplay,
      name: tracker.name,
      target: `<@${args.targetId}>`,
      reactor: `<@${args.reactorId}>`,
      count: ordinal(count),
      link: `https://discord.com/channels/${args.guildId}/${args.channelId}/${args.messageId}`,
    });

    let error: string | undefined;
    try {
      // Only ever post in a channel of the tracker's own server.
      const channel = await discordRequest<{ guild_id?: string }>(`/channels/${announce.channelId}`);
      if (channel.guild_id !== tracker.guildId) {
        error = "That channel isn't in this server. Pick another one.";
      } else {
        await postMessage(announce.channelId, {
          content,
          // Names show either way; only the person who got the point can be pinged.
          allowed_mentions: announce.ping ? { users: [args.targetId] } : { parse: [] },
        });
      }
    } catch (e) {
      console.error("Announcement failed", e);
      error = failure(e);
    }
    await ctx.runMutation(internal.announcements.setError, { trackerId: args.trackerId, error });
  },
});

function failure(error: unknown) {
  if (error instanceof DiscordApiError) {
    if (error.status === 403) {
      return "Otto isn't allowed to post in the announcement channel. Give it View Channel and Send Messages there.";
    }
    if (error.status === 404) return "The announcement channel no longer exists. Pick another one.";
  }
  return "Couldn't post the last announcement.";
}
