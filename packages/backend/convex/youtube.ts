/**
 * YouTube live alerts.
 *
 * Two ways to hear about new videos (streams are videos on YouTube):
 * - WebSub pushes from YouTube's hub when a channel publishes or edits one.
 * - Every few minutes, the channel's public uploads feed (free, no quota),
 *   in case a push never came.
 * Either way only video ids arrive, so `checkVideos` asks the Data API which
 * are live. Upcoming streams are re-checked around their start time, and live
 * ones until they end, so the dashboard's "Live" badge stays right.
 */
import { v } from "convex/values";
import { internal } from "./_generated/api";
import type { Doc } from "./_generated/dataModel";
import { type ActionCtx, internalAction, internalMutation, internalQuery } from "./_generated/server";
import { deliverAlert, sourceUrl } from "./lib/streams";
import {
  feedEntries,
  getVideos,
  videoThumbnail,
  websubRequest,
  youtubeConfigured,
  youtubeVideoUrl,
  type YouTubeVideo,
} from "./lib/youtube";

const MINUTE = 60 * 1000;
const HOUR = 60 * MINUTE;
/** Streams found running longer than this (say, after an outage) are marked live without an alert. */
const ANNOUNCE_WITHIN = 3 * HOUR;
/** Renew a WebSub lease when it has less than this left. */
const RENEW_BEFORE = 3 * 24 * HOUR;

const vState = v.union(v.literal("upcoming"), v.literal("live"), v.literal("done"));

type Check = {
  videoId: string;
  channelId?: string;
  state: "upcoming" | "live" | "done";
  scheduledStartAt?: number;
  startedAt?: number;
  nextCheckAt: number;
};

/**
 * When to look at an upcoming stream again, given when it should start (or,
 * with no schedule, when we first saw it). Null means stop waiting.
 */
function nextUpcomingCheck(at: number, now: number): number | null {
  if (now < at - 2 * HOUR) return Math.min(now + HOUR, at - 5 * MINUTE); // Far off: hourly.
  if (now < at + 2 * HOUR) return now + 2 * MINUTE; // Around the start: often.
  if (now < at + 12 * HOUR) return now + 15 * MINUTE; // Running late.
  return null;
}

/** What a video is now, and when to look at it again. */
function classify(videoId: string, video: YouTubeVideo | undefined, now: number): Check {
  if (!video) return { videoId, state: "done", nextCheckAt: now }; // Private or deleted.
  const details = video.liveStreamingDetails;
  const base = { videoId, channelId: video.snippet.channelId };

  if (video.snippet.liveBroadcastContent === "live") {
    const startedAt = details?.actualStartTime ? Date.parse(details.actualStartTime) : now;
    return { ...base, state: "live", startedAt, nextCheckAt: now + 5 * MINUTE };
  }

  if (video.snippet.liveBroadcastContent === "upcoming") {
    const scheduled = details?.scheduledStartTime ? Date.parse(details.scheduledStartTime) : undefined;
    // Unscheduled ones are timed from when we first saw them, in `record`.
    const next = nextUpcomingCheck(scheduled ?? now, now);
    if (next === null) return { ...base, state: "done", scheduledStartAt: scheduled, nextCheckAt: now }; // Gave up.
    return { ...base, state: "upcoming", scheduledStartAt: scheduled, nextCheckAt: next };
  }

  return { ...base, state: "done", nextCheckAt: now }; // An upload, or a stream that ended.
}

/** Look videos up and act on what changed. `announce: false` only records. */
async function checkVideos(ctx: ActionCtx, videoIds: string[], announce: boolean) {
  const ids = [...new Set(videoIds)];
  if (ids.length === 0) return;
  const videos = await getVideos(ids);
  const byId = new Map(videos.map((video) => [video.id, video]));
  const now = Date.now();
  const checks = ids.map((id) => classify(id, byId.get(id), now));
  const started: { source: Doc<"streamSources">; videoId: string }[] = await ctx.runMutation(
    internal.youtube.record,
    { checks, announce },
  );

  for (const { source, videoId } of started) {
    const video = byId.get(videoId);
    if (!video) continue;
    const url = youtubeVideoUrl(videoId);
    const image = videoThumbnail(video);
    const embed = {
      title: video.snippet.title || `${source.displayName} is live`,
      url,
      color: 0xff0000,
      author: { name: source.displayName, url: sourceUrl(source), icon_url: source.avatarUrl },
      thumbnail: source.avatarUrl ? { url: source.avatarUrl } : undefined,
      image: image ? { url: image } : undefined,
      timestamp: video.liveStreamingDetails?.actualStartTime ?? new Date(now).toISOString(),
      footer: { text: "YouTube" },
    };
    await deliverAlert(ctx, source, { streamer: source.displayName, title: video.snippet.title, game: "", url }, embed);
  }
}

/** Save each check. Returns streams that just went live and should be announced. */
export const record = internalMutation({
  args: {
    checks: v.array(
      v.object({
        videoId: v.string(),
        channelId: v.optional(v.string()),
        state: vState,
        scheduledStartAt: v.optional(v.number()),
        startedAt: v.optional(v.number()),
        nextCheckAt: v.number(),
      }),
    ),
    announce: v.boolean(),
  },
  handler: async (ctx, { checks, announce }) => {
    const now = Date.now();
    const started: { source: Doc<"streamSources">; videoId: string }[] = [];

    for (const check of checks) {
      const row = await ctx.db
        .query("youtubeVideos")
        .withIndex("by_video", (q) => q.eq("videoId", check.videoId))
        .unique();
      const source = check.channelId
        ? await ctx.db
            .query("streamSources")
            .withIndex("by_platform_external", (q) =>
              q.eq("platform", "youtube").eq("externalId", check.channelId!),
            )
            .unique()
        : row && (await ctx.db.get(row.sourceId));
      if (!source) {
        // A channel nobody follows any more.
        if (row) await ctx.db.delete(row._id);
        continue;
      }

      if (check.state === "live") {
        if (!source.isLive || source.liveVideoId !== check.videoId) {
          await ctx.db.patch(source._id, { isLive: true, liveVideoId: check.videoId, lastLiveAt: now });
        }
        const seen = await ctx.db
          .query("streamAnnouncements")
          .withIndex("by_source_stream", (q) => q.eq("sourceId", source._id).eq("streamId", check.videoId))
          .unique();
        if (!seen) {
          await ctx.db.insert("streamAnnouncements", { sourceId: source._id, streamId: check.videoId, at: now });
          const fresh = now - (check.startedAt ?? now) < ANNOUNCE_WITHIN;
          if (announce && fresh) {
            started.push({ source: { ...source, isLive: true, liveVideoId: check.videoId }, videoId: check.videoId });
          }
        }
      } else if (source.liveVideoId === check.videoId) {
        await ctx.db.patch(source._id, { isLive: false, liveVideoId: undefined });
      }

      const fields = {
        state: check.state,
        scheduledStartAt: check.scheduledStartAt,
        nextCheckAt: check.nextCheckAt,
      };
      if (check.state === "upcoming" && check.scheduledStartAt === undefined) {
        // No start time: wait around when we first saw it, then give up.
        const next = nextUpcomingCheck(row?.firstSeenAt ?? now, now);
        if (next === null) {
          fields.state = "done";
          fields.nextCheckAt = now;
        } else {
          fields.nextCheckAt = next;
        }
      }
      if (row) await ctx.db.patch(row._id, fields);
      else {
        await ctx.db.insert("youtubeVideos", {
          sourceId: source._id,
          videoId: check.videoId,
          firstSeenAt: now,
          ...fields,
        });
      }
    }
    return started;
  },
});

export const check = internalAction({
  args: { videoIds: v.array(v.string()) },
  handler: async (ctx, { videoIds }) => {
    if (!youtubeConfigured()) return;
    await checkVideos(ctx, videoIds, true);
  },
});

/** A channel was just followed: subscribe to pushes and note what's already there. */
export const setUpSource = internalAction({
  args: { sourceId: v.id("streamSources"), channelId: v.string() },
  handler: async (ctx, { channelId }) => {
    try {
      await websubRequest(channelId, "subscribe");
    } catch (error) {
      // The daily renewal tries again.
      console.error(error);
    }
    try {
      const entries = await feedEntries(channelId);
      await checkVideos(
        ctx,
        entries.map((e) => e.videoId),
        false,
      );
    } catch (error) {
      // The feed check picks these up later (old streams won't be announced).
      console.error(error);
    }
  },
});

export const unsubscribe = internalAction({
  args: { channelId: v.string() },
  handler: async (_ctx, { channelId }) => {
    if (!youtubeConfigured()) return;
    try {
      await websubRequest(channelId, "unsubscribe");
    } catch (error) {
      console.error(error);
    }
  },
});

// ------------------------------------------------------------ WebSub

/** The hub is confirming a (un)subscribe request. True to accept. */
export const confirmWebSub = internalMutation({
  args: {
    channelId: v.string(),
    mode: v.string(),
    leaseSeconds: v.optional(v.number()),
  },
  handler: async (ctx, { channelId, mode, leaseSeconds }) => {
    const source = await ctx.db
      .query("streamSources")
      .withIndex("by_platform_external", (q) => q.eq("platform", "youtube").eq("externalId", channelId))
      .unique();
    if (mode === "unsubscribe") return source === null;
    if (mode !== "subscribe" || !source) return false;
    await ctx.db.patch(source._id, {
      websubExpiresAt: Date.now() + (leaseSeconds ?? 5 * 24 * 60 * 60) * 1000,
    });
    return true;
  },
});

// ------------------------------------------------------------ polling

export const youtubeSources = internalQuery({
  args: {},
  handler: async (ctx): Promise<Doc<"streamSources">[]> =>
    await ctx.db
      .query("streamSources")
      .withIndex("by_platform_external", (q) => q.eq("platform", "youtube"))
      .collect(),
});

export const unknownVideos = internalQuery({
  args: { videoIds: v.array(v.string()) },
  handler: async (ctx, { videoIds }) => {
    const unknown: string[] = [];
    for (const videoId of videoIds) {
      const row = await ctx.db
        .query("youtubeVideos")
        .withIndex("by_video", (q) => q.eq("videoId", videoId))
        .first();
      if (!row) unknown.push(videoId);
    }
    return unknown;
  },
});

/** Every few minutes: anything new in followed channels' feeds that we haven't seen? */
export const pollFeeds = internalAction({
  args: {},
  handler: async (ctx) => {
    if (!youtubeConfigured()) return;
    const sources = await ctx.runQuery(internal.youtube.youtubeSources, {});
    if (sources.length === 0) return;
    const ids: string[] = [];
    for (let i = 0; i < sources.length; i += 10) {
      const batch = await Promise.all(
        sources.slice(i, i + 10).map((source) =>
          feedEntries(source.externalId).catch((error) => {
            console.error(error);
            return [];
          }),
        ),
      );
      for (const entries of batch) ids.push(...entries.map((e) => e.videoId));
    }
    const unknown = await ctx.runQuery(internal.youtube.unknownVideos, { videoIds: ids });
    await checkVideos(ctx, unknown, true);
  },
});

/** Every couple of minutes: re-check upcoming and live videos that are due. */
export const checkDue = internalMutation({
  args: {},
  handler: async (ctx) => {
    const now = Date.now();
    const due: Doc<"youtubeVideos">[] = [];
    for (const state of ["live", "upcoming"] as const) {
      due.push(
        ...(await ctx.db
          .query("youtubeVideos")
          .withIndex("by_state_next", (q) => q.eq("state", state).lte("nextCheckAt", now))
          .take(50 - due.length)),
      );
    }
    if (due.length === 0) return;
    // Hold them while the check runs so the next tick doesn't double up.
    for (const row of due) await ctx.db.patch(row._id, { nextCheckAt: now + 5 * MINUTE });
    await ctx.scheduler.runAfter(0, internal.youtube.check, { videoIds: due.map((row) => row.videoId) });
  },
});

/** Daily: renew WebSub leases that are running out (or never confirmed). */
export const renewLeases = internalAction({
  args: {},
  handler: async (ctx) => {
    if (!youtubeConfigured()) return;
    const sources = await ctx.runQuery(internal.youtube.youtubeSources, {});
    const cutoff = Date.now() + RENEW_BEFORE;
    for (const source of sources) {
      if (source.websubExpiresAt && source.websubExpiresAt > cutoff) continue;
      try {
        await websubRequest(source.externalId, "subscribe");
      } catch (error) {
        console.error(error);
      }
    }
  },
});
