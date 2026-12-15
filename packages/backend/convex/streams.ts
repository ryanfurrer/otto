/**
 * Live alerts. One streamSources row per streamer (one set of EventSub
 * subscriptions), fanned out to every guild subscription that follows them.
 */
import { v } from "convex/values";
import { internal } from "./_generated/api";
import type { Doc, Id } from "./_generated/dataModel";
import {
  internalAction,
  internalMutation,
  internalQuery,
} from "./_generated/server";
import { audit } from "./lib/audit";
import { DiscordApiError, postMessage } from "./lib/discord";
import {
  fail,
  managerAction,
  managerMutation,
  managerQuery,
} from "./lib/functions";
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

export const DEFAULT_TEMPLATE = "**{streamer}** is live on Twitch! {url}";
const MAX_SUBSCRIPTIONS_PER_GUILD = 50;

function publicSubscription(sub: Doc<"streamSubscriptions">, source: Doc<"streamSources"> | null) {
  return {
    _id: sub._id,
    channelId: sub.channelId,
    pingRoleId: sub.pingRoleId,
    template: sub.template,
    createdAt: sub.createdAt,
    source: source && {
      platform: source.platform,
      login: source.login,
      displayName: source.displayName,
      avatarUrl: source.avatarUrl,
      isLive: source.isLive,
      lastLiveAt: source.lastLiveAt,
      url: `https://twitch.tv/${source.login}`,
    },
  };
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

export const add = managerAction({
  args: {
    url: v.string(),
    channelId: v.string(),
    pingRoleId: v.optional(v.string()),
    template: v.optional(v.string()),
  },
  handler: async (ctx, { guildId, ...args }): Promise<{ displayName: string; login: string; alreadyFollowing: boolean }> => {
    if (!twitchConfigured()) {
      fail("NOT_CONFIGURED", "Twitch alerts aren't set up on this bot yet (missing Twitch credentials).");
    }
    const login = parseTwitchLogin(args.url);
    if (!login) fail("INVALID", "That doesn't look like a Twitch channel URL, e.g. https://twitch.tv/name.");
    const user = await getUserByLogin(ctx, login);
    if (!user) fail("NOT_FOUND", `There's no Twitch channel called "${login}".`);

    const result: { sourceId: Id<"streamSources">; needsEventSub: boolean; alreadyFollowing: boolean } =
      await ctx.runMutation(internal.streams.upsertSubscription, {
        guildId,
        actorId: ctx.actor.discordId,
        actorSource: ctx.actor.source,
        source: {
          externalId: user.id,
          login: user.login,
          displayName: user.display_name,
          avatarUrl: user.profile_image_url || undefined,
        },
        channelId: args.channelId,
        pingRoleId: args.pingRoleId,
        template: args.template,
      });
    if (result.needsEventSub) {
      const eventSubIds = await subscribeToBroadcaster(ctx, user.id);
      await ctx.runMutation(internal.streams.setEventSubIds, {
        sourceId: result.sourceId,
        eventSubIds,
      });
    }
    return { displayName: user.display_name, login: user.login, alreadyFollowing: result.alreadyFollowing };
  },
});

export const upsertSubscription = internalMutation({
  args: {
    guildId: v.string(),
    actorId: v.string(),
    actorSource: v.union(v.literal("discord"), v.literal("dashboard")),
    source: v.object({
      externalId: v.string(),
      login: v.string(),
      displayName: v.string(),
      avatarUrl: v.optional(v.string()),
    }),
    channelId: v.string(),
    pingRoleId: v.optional(v.string()),
    template: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    let source = await ctx.db
      .query("streamSources")
      .withIndex("by_platform_external", (q) =>
        q.eq("platform", "twitch").eq("externalId", args.source.externalId),
      )
      .unique();
    if (source) {
      await ctx.db.patch(source._id, {
        login: args.source.login,
        displayName: args.source.displayName,
        avatarUrl: args.source.avatarUrl,
      });
    } else {
      const id = await ctx.db.insert("streamSources", {
        platform: "twitch",
        ...args.source,
        isLive: false,
        eventSubIds: [],
      });
      source = (await ctx.db.get(id))!;
    }

    const actor = { discordId: args.actorId, source: args.actorSource };
    const existing = await ctx.db
      .query("streamSubscriptions")
      .withIndex("by_guild_source", (q) => q.eq("guildId", args.guildId).eq("sourceId", source._id))
      .unique();
    const template = args.template?.trim() || undefined;
    if (existing) {
      await ctx.db.patch(existing._id, {
        channelId: args.channelId,
        pingRoleId: args.pingRoleId,
        template,
      });
      await audit(ctx, args.guildId, actor, "stream.update", source.displayName);
    } else {
      const count = (
        await ctx.db
          .query("streamSubscriptions")
          .withIndex("by_guild", (q) => q.eq("guildId", args.guildId))
          .collect()
      ).length;
      if (count >= MAX_SUBSCRIPTIONS_PER_GUILD) {
        fail("LIMIT", `A server can follow up to ${MAX_SUBSCRIPTIONS_PER_GUILD} streamers.`);
      }
      await ctx.db.insert("streamSubscriptions", {
        guildId: args.guildId,
        sourceId: source._id,
        channelId: args.channelId,
        pingRoleId: args.pingRoleId,
        template,
        addedBy: args.actorId,
        createdAt: Date.now(),
      });
      await audit(ctx, args.guildId, actor, "stream.add", source.displayName);
    }
    return {
      sourceId: source._id,
      needsEventSub: source.eventSubIds.length === 0,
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
    /** null clears the ping. */
    pingRoleId: v.optional(v.union(v.string(), v.null())),
    /** null or "" restores the default message. */
    template: v.optional(v.union(v.string(), v.null())),
  },
  handler: async (ctx, { guildId, subscriptionId, ...changes }) => {
    const sub = await ctx.db.get(subscriptionId);
    if (!sub || sub.guildId !== guildId) fail("NOT_FOUND", "Subscription not found.");
    const patch: Partial<Doc<"streamSubscriptions">> = {};
    if (changes.channelId !== undefined) patch.channelId = changes.channelId;
    if (changes.pingRoleId !== undefined) patch.pingRoleId = changes.pingRoleId ?? undefined;
    if (changes.template !== undefined) patch.template = changes.template?.trim() || undefined;
    await ctx.db.patch(subscriptionId, patch);
    const source = await ctx.db.get(sub.sourceId);
    await audit(ctx, guildId, ctx.actor, "stream.update", source?.displayName);
  },
});

export const remove = managerMutation({
  args: { subscriptionId: v.id("streamSubscriptions") },
  handler: async (ctx, { guildId, subscriptionId }) => {
    const sub = await ctx.db.get(subscriptionId);
    if (!sub || sub.guildId !== guildId) fail("NOT_FOUND", "Subscription not found.");
    await ctx.db.delete(subscriptionId);
    const source = await ctx.db.get(sub.sourceId);
    await audit(ctx, guildId, ctx.actor, "stream.remove", source?.displayName);
    const remaining = await ctx.db
      .query("streamSubscriptions")
      .withIndex("by_source", (q) => q.eq("sourceId", sub.sourceId))
      .first();
    if (!remaining && source) {
      await ctx.db.delete(source._id);
      if (source.eventSubIds.length > 0) {
        await ctx.scheduler.runAfter(0, internal.streams.unsubscribe, {
          eventSubIds: source.eventSubIds,
        });
      }
    }
    return { displayName: source?.displayName };
  },
});

/** For the bot's /streams remove: find a guild's subscription by Twitch login. */
export const findByLogin = managerQuery({
  args: { login: v.string() },
  handler: async (ctx, { guildId, login }) => {
    const parsed = parseTwitchLogin(login) ?? login.toLowerCase();
    const subs = await ctx.db
      .query("streamSubscriptions")
      .withIndex("by_guild", (q) => q.eq("guildId", guildId))
      .collect();
    for (const sub of subs) {
      const source = await ctx.db.get(sub.sourceId);
      if (source?.login === parsed) return publicSubscription(sub, source);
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
        console.error(`Failed to delete EventSub subscription ${id}`, error);
      }
    }
  },
});

// ------------------------------------------------------- notifications

export const sourceByExternalId = internalQuery({
  args: { externalId: v.string() },
  handler: async (ctx, { externalId }) => {
    return await ctx.db
      .query("streamSources")
      .withIndex("by_platform_external", (q) => q.eq("platform", "twitch").eq("externalId", externalId))
      .unique();
  },
});

/** Mark live and claim the announcement. False if it was already announced. */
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
      if (guild?.active) targets.push(sub);
    }
    return { source, targets };
  },
});

export function renderTemplate(
  template: string,
  vars: { streamer: string; title: string; game: string; url: string },
) {
  return template.replace(/\{(streamer|title|game|url)\}/g, (_, key: keyof typeof vars) => vars[key]);
}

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
      console.error("Get Streams failed", error);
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
    const { source, targets } = delivery;
    const url = `https://twitch.tv/${source.login}`;
    const vars = {
      streamer: source.displayName,
      title: stream?.title ?? "",
      game: stream?.game_name ?? "",
      url,
    };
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

    for (const sub of targets) {
      const text = renderTemplate(sub.template ?? DEFAULT_TEMPLATE, vars);
      const isEveryone = sub.pingRoleId === sub.guildId;
      const ping = sub.pingRoleId ? (isEveryone ? "@everyone " : `<@&${sub.pingRoleId}> `) : "";
      try {
        await postMessage(sub.channelId, {
          content: ping + text,
          embeds: [embed],
          allowed_mentions: isEveryone
            ? { parse: ["everyone"] }
            : { roles: sub.pingRoleId ? [sub.pingRoleId] : [] },
        });
      } catch (error) {
        const reason =
          error instanceof DiscordApiError && error.status === 403
            ? "missing permission to post"
            : String(error);
        console.error(`Alert for ${source.login} to ${sub.guildId}/${sub.channelId} failed: ${reason}`);
      }
    }
  },
});

// ------------------------------------------------------------ upkeep

export const allSources = internalQuery({
  args: {},
  handler: async (ctx): Promise<Doc<"streamSources">[]> =>
    await ctx.db.query("streamSources").collect(),
});

/** Daily: make sure every followed streamer has healthy EventSub subscriptions. */
export const reconcile = internalAction({
  args: {},
  handler: async (ctx) => {
    if (!twitchConfigured()) return;
    const sources = await ctx.runQuery(internal.streams.allSources, {});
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
