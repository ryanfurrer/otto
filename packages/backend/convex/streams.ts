/**
 * Live alerts. One streamSources row per streamer (Twitch channel or YouTube
 * channel), fanned out to every guild subscription that follows them.
 * Twitch pushes stream.online through EventSub (this file); YouTube is
 * watched in youtube.ts.
 */
import { v } from "convex/values";
import { internal } from "./_generated/api";
import type { Doc, Id } from "./_generated/dataModel";
import {
  internalMutation,
  internalQuery,
} from "./_generated/server";
import { internalAction, reportError } from "./lib/reportError";
import { audit } from "./lib/audit";
import {
  fail,
  managerAction,
  managerMutation,
  managerQuery,
} from "./lib/functions";
import { isOwner, limit, LIMITS } from "./lib/limits";
import { noteLimitReached } from "./lib/noticeCenter";
import { countUse } from "./lib/usage";
import { failingChannels } from "./lib/postFailures";
import { deliverAlert, pingRoles, releaseSource, sourceUrl } from "./lib/streams";
import { PLATFORM_NAMES, STREAM_TEMPLATE_MAX } from "./lib/streamTemplates";
import {
  deleteSubscription,
  getStream,
  getUserByLogin,
  listSubscriptions,
  parseTwitchLogin,
  subscribeToBroadcaster,
  twitchConfigured,
  type TwitchStream,
} from "./lib/twitch";
import { getChannel, looksLikeYouTube, parseYouTubeChannel, youtubeConfigured } from "./lib/youtube";

// Channels per server and roles per alert are in lib/limits.ts, where staff can change them.

/** Unique, valid role ids, at most `max` of them. */
function checkPings(roleIds: string[], max: number = LIMITS.liveAlertPingRoles.max) {
  const unique = [...new Set(roleIds)];
  if (unique.some((id) => !/^\d{17,20}$/.test(id))) fail("INVALID", "That isn't a role.");
  if (unique.length > max) fail("LIMIT", `An alert can ping up to ${max} ${max === 1 ? "role" : "roles"}.`);
  return unique;
}

/** The server's ping limit for this person (the owner has none). */
async function pingLimit(ctx: Parameters<typeof limit>[0], guildId: string, actorId: string) {
  return isOwner(actorId) ? undefined : await limit(ctx, "liveAlertPingRoles", guildId);
}
const vPlatform = v.union(v.literal("twitch"), v.literal("youtube"));

function publicSubscription(sub: Doc<"streamSubscriptions">, source: Doc<"streamSources"> | null) {
  return {
    _id: sub._id,
    channelId: sub.channelId,
    pingRoleIds: pingRoles(sub),
    template: sub.template,
    createdAt: sub.createdAt,
    source: source && {
      platform: source.platform,
      login: source.login,
      displayName: source.displayName,
      avatarUrl: source.avatarUrl,
      isLive: source.isLive,
      lastLiveAt: source.lastLiveAt,
      url: sourceUrl(source),
      liveUrl:
        source.platform === "youtube" && source.isLive && source.liveVideoId
          ? `https://www.youtube.com/watch?v=${source.liveVideoId}`
          : sourceUrl(source),
    },
  };
}

function checkTemplate(template: string | null | undefined) {
  if (template && template.trim().length > STREAM_TEMPLATE_MAX) {
    fail("INVALID", `Keep the message to ${STREAM_TEMPLATE_MAX} characters or fewer.`);
  }
}

// ------------------------------------------------------------ config

export const list = managerQuery({
  args: {},
  handler: async (ctx, { guildId }) => {
    const subs = await ctx.db
      .query("streamSubscriptions")
      .withIndex("by_guild", (q) => q.eq("guildId", guildId))
      .collect();
    return await Promise.all(
      subs.map(async (sub) => publicSubscription(sub, await ctx.db.get(sub.sourceId))),
    );
  },
});

type FoundChannel = {
  platform: "twitch" | "youtube";
  externalId: string;
  login: string;
  displayName: string;
  avatarUrl?: string;
};

/** Turn a pasted Twitch or YouTube link (or name) into the channel it points at. */
async function findChannel(ctx: Parameters<typeof getUserByLogin>[0], input: string): Promise<FoundChannel> {
  if (looksLikeYouTube(input)) {
    if (!youtubeConfigured()) {
      fail("NOT_CONFIGURED", "YouTube alerts aren't set up on this bot yet (missing YouTube credentials).");
    }
    const ref = parseYouTubeChannel(input);
    if (!ref) {
      fail("INVALID", "That doesn't look like a YouTube channel link. Try one like https://www.youtube.com/@name.");
    }
    if (ref.kind === "custom") {
      fail("INVALID", "YouTube can't look up /c/ links. Use the channel's @handle link instead.");
    }
    const channel = await getChannel(ref);
    if (!channel) fail("NOT_FOUND", "There's no YouTube channel at that link.");
    return {
      platform: "youtube",
      externalId: channel.id,
      login: channel.login,
      displayName: channel.title,
      avatarUrl: channel.avatarUrl,
    };
  }

  if (!twitchConfigured()) {
    fail("NOT_CONFIGURED", "Twitch alerts aren't set up on this bot yet (missing Twitch credentials).");
  }
  const login = parseTwitchLogin(input);
  if (!login) {
    fail("INVALID", "Paste a Twitch or YouTube channel link, like https://twitch.tv/name or https://www.youtube.com/@name.");
  }
  const user = await getUserByLogin(ctx, login);
  if (!user) fail("NOT_FOUND", `There's no Twitch channel called "${login}".`);
  return {
    platform: "twitch",
    externalId: user.id,
    login: user.login,
    displayName: user.display_name,
    avatarUrl: user.profile_image_url || undefined,
  };
}

export const add = managerAction({
  args: {
    url: v.string(),
    channelId: v.string(),
    /** Older bots: one role. */
    pingRoleId: v.optional(v.string()),
    pingRoleIds: v.optional(v.array(v.string())),
    template: v.optional(v.string()),
  },
  handler: async (
    ctx,
    { guildId, ...args },
  ): Promise<{ displayName: string; login: string; platform: "twitch" | "youtube"; alreadyFollowing: boolean }> => {
    checkTemplate(args.template);
    const pingRoleIds = checkPings(args.pingRoleIds ?? (args.pingRoleId ? [args.pingRoleId] : []));
    const channel = await findChannel(ctx, args.url);

    const result: { sourceId: Id<"streamSources">; isNew: boolean; alreadyFollowing: boolean } =
      await ctx.runMutation(internal.streams.upsertSubscription, {
        guildId,
        actorId: ctx.actor.discordId,
        actorSource: ctx.actor.source,
        source: channel,
        channelId: args.channelId,
        pingRoleIds,
        template: args.template,
      });

    if (channel.platform === "twitch" && result.isNew) {
      const eventSubIds = await subscribeToBroadcaster(ctx, channel.externalId);
      await ctx.runMutation(internal.streams.setEventSubIds, {
        sourceId: result.sourceId,
        eventSubIds,
      });
    }
    if (channel.platform === "youtube" && result.isNew) {
      // Subscribe for pushes and note what's already out there, so old
      // uploads (or a stream that's already running) aren't announced.
      await ctx.runAction(internal.youtube.setUpSource, {
        sourceId: result.sourceId,
        channelId: channel.externalId,
      });
    }
    return {
      displayName: channel.displayName,
      login: channel.login,
      platform: channel.platform,
      alreadyFollowing: result.alreadyFollowing,
    };
  },
});

export const upsertSubscription = internalMutation({
  args: {
    guildId: v.string(),
    actorId: v.string(),
    actorSource: v.union(v.literal("discord"), v.literal("dashboard")),
    source: v.object({
      platform: vPlatform,
      externalId: v.string(),
      login: v.string(),
      displayName: v.string(),
      avatarUrl: v.optional(v.string()),
    }),
    channelId: v.string(),
    pingRoleIds: v.array(v.string()),
    template: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    const { platform, ...details } = args.source;
    let source = await ctx.db
      .query("streamSources")
      .withIndex("by_platform_external", (q) =>
        q.eq("platform", platform).eq("externalId", details.externalId),
      )
      .unique();
    // Twitch sources without EventSub ids (a failed setup) get another go.
    const isNew = !source || (platform === "twitch" && source.eventSubIds.length === 0);
    if (source) {
      await ctx.db.patch(source._id, {
        login: details.login,
        displayName: details.displayName,
        avatarUrl: details.avatarUrl,
      });
    } else {
      const id = await ctx.db.insert("streamSources", {
        platform,
        ...details,
        isLive: false,
        eventSubIds: [],
      });
      source = (await ctx.db.get(id))!;
    }

    checkPings(args.pingRoleIds, await pingLimit(ctx, args.guildId, args.actorId));
    const actor = { discordId: args.actorId, source: args.actorSource };
    const label = `${source.displayName} (${PLATFORM_NAMES[platform]})`;
    const existing = await ctx.db
      .query("streamSubscriptions")
      .withIndex("by_guild_source", (q) => q.eq("guildId", args.guildId).eq("sourceId", source._id))
      .unique();
    const template = args.template?.trim() || undefined;
    if (existing) {
      await ctx.db.patch(existing._id, {
        channelId: args.channelId,
        pingRoleId: undefined,
        pingRoleIds: args.pingRoleIds,
        template,
      });
      await audit(ctx, args.guildId, actor, "stream.update", label);
    } else {
      if (!isOwner(args.actorId)) {
        const max = await limit(ctx, "liveAlertChannels", args.guildId);
        const count = (
          await ctx.db
            .query("streamSubscriptions")
            .withIndex("by_guild", (q) => q.eq("guildId", args.guildId))
            .take(max)
        ).length;
        if (count >= max) {
          fail("LIMIT", `A server can have up to ${max} live alerts.`);
        }
        await noteLimitReached(ctx, args.guildId, "liveAlertChannels", max, count + 1);
      }
      await ctx.db.insert("streamSubscriptions", {
        guildId: args.guildId,
        sourceId: source._id,
        channelId: args.channelId,
        pingRoleIds: args.pingRoleIds,
        template,
        addedBy: args.actorId,
        createdAt: Date.now(),
      });
      await audit(ctx, args.guildId, actor, "stream.add", label);
    }
    return {
      sourceId: source._id,
      isNew,
      alreadyFollowing: existing !== null,
    };
  },
});

export const setEventSubIds = internalMutation({
  args: { sourceId: v.id("streamSources"), eventSubIds: v.array(v.string()) },
  handler: async (ctx, { sourceId, eventSubIds }) => {
    if (await ctx.db.get(sourceId)) await ctx.db.patch(sourceId, { eventSubIds });
  },
});

export const update = managerMutation({
  args: {
    subscriptionId: v.id("streamSubscriptions"),
    channelId: v.optional(v.string()),
    /** Older bots: one role; null clears the ping. */
    pingRoleId: v.optional(v.union(v.string(), v.null())),
    /** Roles to ping; empty pings nobody. */
    pingRoleIds: v.optional(v.array(v.string())),
    /** null or "" restores the default message. */
    template: v.optional(v.union(v.string(), v.null())),
  },
  handler: async (ctx, { guildId, subscriptionId, ...changes }) => {
    const sub = await ctx.db.get(subscriptionId);
    if (!sub || sub.guildId !== guildId) fail("NOT_FOUND", "That live alert doesn't exist anymore.");
    checkTemplate(changes.template);
    const patch: Partial<Doc<"streamSubscriptions">> = {};
    if (changes.channelId !== undefined) patch.channelId = changes.channelId;
    const pings = changes.pingRoleIds ?? (changes.pingRoleId !== undefined ? (changes.pingRoleId ? [changes.pingRoleId] : []) : undefined);
    if (pings !== undefined) {
      patch.pingRoleIds = checkPings(pings, await pingLimit(ctx, guildId, ctx.actor.discordId));
      patch.pingRoleId = undefined;
    }
    if (changes.template !== undefined) patch.template = changes.template?.trim() || undefined;
    await ctx.db.patch(subscriptionId, patch);
    const source = await ctx.db.get(sub.sourceId);
    await audit(
      ctx,
      guildId,
      ctx.actor,
      "stream.update",
      source ? `${source.displayName} (${PLATFORM_NAMES[source.platform]})` : undefined,
    );
  },
});

export const remove = managerMutation({
  args: { subscriptionId: v.id("streamSubscriptions") },
  handler: async (ctx, { guildId, subscriptionId }) => {
    const sub = await ctx.db.get(subscriptionId);
    if (!sub || sub.guildId !== guildId) fail("NOT_FOUND", "That live alert doesn't exist anymore.");
    await ctx.db.delete(subscriptionId);
    const source = await ctx.db.get(sub.sourceId);
    await audit(
      ctx,
      guildId,
      ctx.actor,
      "stream.remove",
      source ? `${source.displayName} (${PLATFORM_NAMES[source.platform]})` : undefined,
    );
    const remaining = await ctx.db
      .query("streamSubscriptions")
      .withIndex("by_source", (q) => q.eq("sourceId", sub.sourceId))
      .first();
    if (!remaining && source) await releaseSource(ctx, source);
    return { displayName: source?.displayName };
  },
});

/** Point every alert in the server at one channel (Settings' "Move all alerts here"). */
export const moveAll = managerMutation({
  args: { channelId: v.string() },
  handler: async (ctx, { guildId, channelId }) => {
    if (!/^\d{17,20}$/.test(channelId)) fail("INVALID", "That isn't a channel.");
    const subs = await ctx.db
      .query("streamSubscriptions")
      .withIndex("by_guild", (q) => q.eq("guildId", guildId))
      .collect();
    const moving = subs.filter((sub) => sub.channelId !== channelId);
    for (const sub of moving) await ctx.db.patch(sub._id, { channelId });
    if (moving.length > 0) {
      await audit(
        ctx,
        guildId,
        ctx.actor,
        "stream.moveAll",
        `${moving.length} ${moving.length === 1 ? "alert" : "alerts"} → <#${channelId}>`,
      );
    }
    return { moved: moving.length };
  },
});

/**
 * For the bot's /streams remove: find a guild's subscription. Autocomplete
 * sends "platform:login"; typed text is matched against either platform.
 */
export const findByLogin = managerQuery({
  args: { login: v.string() },
  handler: async (ctx, { guildId, login }) => {
    const prefixed = /^(twitch|youtube):(.+)$/.exec(login);
    const platform = prefixed?.[1];
    const wanted = (prefixed?.[2] ?? login).trim().replace(/^@/, "").toLowerCase();
    const subs = await ctx.db
      .query("streamSubscriptions")
      .withIndex("by_guild", (q) => q.eq("guildId", guildId))
      .collect();
    const twitchLogin = parseTwitchLogin(login);
    for (const sub of subs) {
      const source = await ctx.db.get(sub.sourceId);
      if (!source || (platform && source.platform !== platform)) continue;
      if (
        source.login.toLowerCase() === wanted ||
        (source.platform === "twitch" && source.login === twitchLogin) ||
        source.displayName.toLowerCase() === wanted
      ) {
        return publicSubscription(sub, source);
      }
    }
    return null;
  },
});

export const unsubscribe = internalAction({
  args: { eventSubIds: v.array(v.string()) },
  handler: async (ctx, { eventSubIds }) => {
    for (const id of eventSubIds) {
      try {
        await deleteSubscription(ctx, id);
      } catch (error) {
        await reportError("Failed to delete an EventSub subscription", error, { id });
      }
    }
  },
});

// ------------------------------------------------------- notifications

/** Mark live and claim the announcement. Null if it was already announced. */
export const claimAnnouncement = internalMutation({
  args: { externalId: v.string(), streamId: v.string() },
  handler: async (ctx, { externalId, streamId }) => {
    const source = await ctx.db
      .query("streamSources")
      .withIndex("by_platform_external", (q) => q.eq("platform", "twitch").eq("externalId", externalId))
      .unique();
    if (!source) return null;
    await ctx.db.patch(source._id, { isLive: true, lastLiveAt: Date.now() });
    const seen = await ctx.db
      .query("streamAnnouncements")
      .withIndex("by_source_stream", (q) => q.eq("sourceId", source._id).eq("streamId", streamId))
      .unique();
    if (seen) return null;
    await ctx.db.insert("streamAnnouncements", { sourceId: source._id, streamId, at: Date.now() });
    await countUse(ctx, "live alert");
    return source._id;
  },
});

export const markOffline = internalMutation({
  args: { externalId: v.string() },
  handler: async (ctx, { externalId }) => {
    const source = await ctx.db
      .query("streamSources")
      .withIndex("by_platform_external", (q) => q.eq("platform", "twitch").eq("externalId", externalId))
      .unique();
    if (source) await ctx.db.patch(source._id, { isLive: false });
  },
});

export const deliveryTargets = internalQuery({
  args: { sourceId: v.id("streamSources") },
  handler: async (ctx, { sourceId }) => {
    const source = await ctx.db.get(sourceId);
    if (!source) return null;
    const subs = await ctx.db
      .query("streamSubscriptions")
      .withIndex("by_source", (q) => q.eq("sourceId", sourceId))
      .collect();
    const targets = [];
    for (const sub of subs) {
      const guild = await ctx.db
        .query("guilds")
        .withIndex("by_guildId", (q) => q.eq("guildId", sub.guildId))
        .unique();
      if (guild?.active) targets.push({ ...sub, failing: await failingChannels(ctx, sub.guildId, "liveAlerts") });
    }
    return { source, targets };
  },
});

/** stream.online arrived: fetch details (retrying while Helix catches up), then post. */
export const announce = internalAction({
  args: {
    externalId: v.string(),
    streamId: v.string(),
    login: v.string(),
    displayName: v.string(),
    attempt: v.number(),
    sourceId: v.optional(v.id("streamSources")),
  },
  handler: async (ctx, args) => {
    let sourceId = args.sourceId;
    if (args.attempt === 0) {
      const claimed = await ctx.runMutation(internal.streams.claimAnnouncement, {
        externalId: args.externalId,
        streamId: args.streamId,
      });
      if (!claimed) return; // Unknown streamer or already announced.
      sourceId = claimed;
    }
    if (!sourceId) return;

    let stream: TwitchStream | null = null;
    try {
      stream = await getStream(ctx, args.externalId);
    } catch (error) {
      await reportError("Get Streams failed", error);
    }
    // Helix can lag a few seconds behind EventSub.
    if (!stream && args.attempt < 3) {
      await ctx.scheduler.runAfter(15_000, internal.streams.announce, {
        ...args,
        sourceId,
        attempt: args.attempt + 1,
      });
      return;
    }

    const delivery = await ctx.runQuery(internal.streams.deliveryTargets, { sourceId });
    if (!delivery) return;
    const { source } = delivery;
    const url = sourceUrl(source);
    const embed = {
      title: stream?.title || `${source.displayName} is live`,
      url,
      color: 0x9146ff,
      author: { name: source.displayName, url, icon_url: source.avatarUrl },
      thumbnail: source.avatarUrl ? { url: source.avatarUrl } : undefined,
      fields: stream?.game_name ? [{ name: "Playing", value: stream.game_name, inline: true }] : [],
      image: stream
        ? {
            url:
              stream.thumbnail_url.replace("{width}", "1280").replace("{height}", "720") +
              `?t=${Date.now()}`,
          }
        : undefined,
      timestamp: stream?.started_at ?? new Date().toISOString(),
      footer: { text: "Twitch" },
    };
    await deliverAlert(
      ctx,
      source,
      { streamer: source.displayName, title: stream?.title ?? "", game: stream?.game_name ?? "", url },
      embed,
    );
  },
});

// ------------------------------------------------------------ upkeep

export const twitchSources = internalQuery({
  args: {},
  handler: async (ctx): Promise<Doc<"streamSources">[]> =>
    await ctx.db
      .query("streamSources")
      .withIndex("by_platform_external", (q) => q.eq("platform", "twitch"))
      .collect(),
});

/** Daily: make sure every followed Twitch channel has healthy EventSub subscriptions. */
export const reconcile = internalAction({
  args: {},
  handler: async (ctx) => {
    if (!twitchConfigured()) return;
    const sources = await ctx.runQuery(internal.streams.twitchSources, {});
    const live = await listSubscriptions(ctx);
    const healthy = new Set(live.filter((s) => s.status === "enabled").map((s) => s.id));
    const wanted = new Set<string>();

    for (const source of sources) {
      const ok = source.eventSubIds.length === 2 && source.eventSubIds.every((id) => healthy.has(id));
      if (ok) {
        source.eventSubIds.forEach((id) => wanted.add(id));
        continue;
      }
      for (const id of source.eventSubIds) {
        if (live.some((s) => s.id === id)) await deleteSubscription(ctx, id).catch(() => {});
      }
      const ids = await subscribeToBroadcaster(ctx, source.externalId);
      ids.forEach((id) => wanted.add(id));
      await ctx.runMutation(internal.streams.setEventSubIds, { sourceId: source._id, eventSubIds: ids });
    }
    // Subscriptions pointing at us that nothing uses any more.
    for (const sub of live) {
      if (!wanted.has(sub.id) && sub.status === "enabled") {
        await deleteSubscription(ctx, sub.id).catch(() => {});
      }
    }
  },
});

export const pruneAnnouncements = internalMutation({
  args: {},
  handler: async (ctx) => {
    const cutoff = Date.now() - 30 * 24 * 60 * 60 * 1000;
    const old = await ctx.db.query("streamAnnouncements").order("asc").take(500);
    for (const row of old) if (row.at < cutoff) await ctx.db.delete(row._id);
    // YouTube videos settled long ago. The feed only lists the latest 15, so
    // anything this old won't come back round.
    const settled = await ctx.db
      .query("youtubeVideos")
      .withIndex("by_state_next", (q) => q.eq("state", "done").lt("nextCheckAt", cutoff))
      .take(500);
    for (const row of settled) await ctx.db.delete(row._id);
  },
});

export const cachedTwitchToken = internalQuery({
  args: {},
  handler: async (ctx) => await ctx.db.query("twitchAuth").first(),
});

export const storeTwitchToken = internalMutation({
  args: { accessToken: v.string(), expiresAt: v.number() },
  handler: async (ctx, args) => {
    const existing = await ctx.db.query("twitchAuth").first();
    if (existing) await ctx.db.replace(existing._id, args);
    else await ctx.db.insert("twitchAuth", args);
  },
});
