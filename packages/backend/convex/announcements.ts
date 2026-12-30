/**
 * Posts a tracker's announcement when a reaction counts (see lib/announce.ts).
 * Scheduled by `trackers.recordReaction` for reactions that actually counted
 * (never for past messages counted by a backfill), and by
 * `trackers.removeReaction` when someone takes theirs back. Mods clearing a
 * message's reactions don't announce anything.
 */
import { v } from "convex/values";
import { internal } from "./_generated/api";
import { internalMutation, internalQuery } from "./_generated/server";
import { internalAction, reportError } from "./lib/reportError";
import { announceTemplate, ordinal, renderAnnouncement } from "./lib/announce";
import { DiscordApiError, discordRequest, everyoneCanView, isAccessError, postMessage, userAvatarUrl } from "./lib/discord";
import { failingChannels, notePostFailure, notePostSuccess } from "./lib/postFailures";
import { allowOttoText, FEATURE_NEEDS } from "./lib/postProblems";
import { SUMMARY_COLOR } from "./lib/summaryEmbed";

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
    const failing = await failingChannels(ctx, tracker.guildId, "announcements");
    return { tracker, count: total?.count ?? 0, failing };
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
    /**
     * "pileOn": it counted against the reactor for piling on. "rescind": the
     * reactor took their reaction back. "pileOnRescind": they took back a
     * pile-on. Default: it counted.
     */
    kind: v.optional(
      v.union(v.literal("count"), v.literal("pileOn"), v.literal("rescind"), v.literal("pileOnRescind")),
    ),
  },
  handler: async (ctx, args) => {
    const data = await ctx.runQuery(internal.announcements.context, {
      trackerId: args.trackerId,
      targetId: args.targetId,
    });
    if (!data) return;
    const { tracker, count, failing } = data;
    const announce = tracker.announce!;

    const template = announceTemplate(announce, args.kind);
    const messageUrl = `https://discord.com/channels/${args.guildId}/${args.channelId}/${args.messageId}`;
    const content = renderAnnouncement(template, {
      emoji: tracker.emojiDisplay,
      name: tracker.name,
      target: `<@${args.targetId}>`,
      reactor: `<@${args.reactorId}>`,
      count: ordinal(count),
      link: messageUrl,
    });

    const target = { guildId: tracker.guildId, feature: "announcements" as const, channelId: announce.channelId };
    let error: string | undefined;
    try {
      // Only ever post in a channel of the tracker's own server.
      const channel = await discordRequest<{ guild_id?: string }>(`/channels/${announce.channelId}`);
      if (channel.guild_id !== tracker.guildId) {
        error = "That channel isn't in this server. Pick another one.";
      } else {
        const quote = announce.quote ? await quoteEmbed(args, announce.channelId) : null;
        await postMessage(announce.channelId, {
          content,
          ...(quote ? { embeds: [quote] } : {}),
          components: [
            { type: 1, components: [{ type: 2, style: 5, label: "Jump to message", url: messageUrl }] },
          ],
          // Names show either way; only the person who got the point can be pinged.
          // Mentions inside the quote never ping (embeds don't), and neither do the template's others.
          allowed_mentions: announce.ping ? { users: [args.targetId] } : { parse: [] },
        });
        await notePostSuccess(ctx, target, failing);
      }
    } catch (e) {
      if (isAccessError(e)) console.warn("Announcement failed", e);
      else await reportError("Announcement failed", e);
      await notePostFailure(ctx, target, e);
      error = failure(e);
    }
    await ctx.runMutation(internal.announcements.setError, { trackerId: args.trackerId, error });
  },
});

type QuotedMessage = {
  content: string;
  timestamp: string;
  author: { id: string; username: string; global_name?: string | null; avatar?: string | null };
  attachments?: { filename: string; url: string; content_type?: string }[];
};

const QUOTE_MAX = 300;

/**
 * A card quoting the message that got the reaction: its author, text, first
 * image and time. Skipped (null) when the message is in a channel not everyone
 * in the server can see, unless the announcement posts in that same channel,
 * so private text never lands somewhere more public. Also null when the
 * message is gone or has nothing to show; the announcement posts without it.
 */
async function quoteEmbed(
  args: { guildId: string; channelId: string; messageId: string },
  announceChannelId: string,
) {
  try {
    if (args.channelId !== announceChannelId && !(await everyoneCanView(args.guildId, args.channelId))) return null;
    const [message, channel] = await Promise.all([
      discordRequest<QuotedMessage>(`/channels/${args.channelId}/messages/${args.messageId}`),
      discordRequest<{ name?: string }>(`/channels/${args.channelId}`),
    ]);
    const text = message.content.trim();
    const attachments = message.attachments ?? [];
    const image = attachments.find((a) => a.content_type?.startsWith("image/"));
    const files = attachments.filter((a) => a !== image).map((a) => `📎 ${a.filename}`);
    const description = [text.length > QUOTE_MAX ? `${text.slice(0, QUOTE_MAX - 1).trimEnd()}…` : text, ...files]
      .filter(Boolean)
      .join("\n");
    if (!description && !image) return null;
    const name = message.author.global_name || message.author.username;
    return {
      color: SUMMARY_COLOR,
      author: { name: channel.name ? `${name} in #${channel.name}` : name, icon_url: userAvatarUrl(message.author) },
      ...(description ? { description } : {}),
      ...(image ? { image: { url: image.url } } : {}),
      timestamp: message.timestamp,
    };
  } catch (error) {
    console.warn("Couldn't quote the message", error);
    return null;
  }
}

function failure(error: unknown) {
  if (error instanceof DiscordApiError) {
    if (error.status === 403) {
      return `Otto can't post in the announcement channel. ${allowOttoText(FEATURE_NEEDS.announcements)}`;
    }
    if (error.status === 404) return "The announcement channel no longer exists. Pick another one.";
  }
  return "Couldn't post the last announcement.";
}
