import { defineSchema, defineTable } from "convex/server";
import { v } from "convex/values";
import { vBucket, vPeriod, vWeekStart } from "./lib/periods";

export const vTrackerAccess = v.union(v.literal("everyone"), v.literal("roles"));
export const vActorSource = v.union(v.literal("discord"), v.literal("dashboard"));

export default defineSchema({
  // ---------------------------------------------------------------- core

  /** Dashboard accounts. Created by Convex Auth on first Discord sign-in. */
  users: defineTable({
    discordId: v.string(),
    username: v.string(),
    name: v.string(),
    avatarUrl: v.string(),
  }).index("by_discordId", ["discordId"]),

  /** One row per Discord server the bot has joined. */
  guilds: defineTable({
    guildId: v.string(),
    name: v.string(),
    iconUrl: v.optional(v.string()),
    /** False once the bot is removed. Data is kept in case it comes back. */
    active: v.boolean(),
    timezone: v.string(),
    weekStart: vWeekStart,
    /** Roles that can manage the bot, on top of owner/Administrator/Manage Server. */
    managerRoleIds: v.array(v.string()),
    publicLeaderboard: v.boolean(),
    joinedAt: v.number(),
  }).index("by_guildId", ["guildId"]),

  /** Display info for people who show up on leaderboards. */
  discordUsers: defineTable({
    userId: v.string(),
    username: v.string(),
    displayName: v.string(),
    avatarUrl: v.optional(v.string()),
    updatedAt: v.number(),
  }).index("by_userId", ["userId"]),

  /** Dashboard permission checks, refreshed from Discord by `access.ts`. */
  permissionCache: defineTable({
    guildId: v.string(),
    discordId: v.string(),
    canManage: v.boolean(),
    isAdmin: v.boolean(),
    checkedAt: v.number(),
  }).index("by_guild_user", ["guildId", "discordId"]),

  auditLog: defineTable({
    guildId: v.string(),
    actorId: v.string(),
    source: vActorSource,
    action: v.string(),
    details: v.optional(v.string()),
    at: v.number(),
  }).index("by_guild", ["guildId", "at"]),

  // ------------------------------------------------------------ trackers

  /** A reaction counter, e.g. kudos or bans. */
  trackers: defineTable({
    guildId: v.string(),
    key: v.string(),
    name: v.string(),
    /** Normalized match key: custom emoji id, or the unicode emoji without FE0F. */
    emoji: v.string(),
    /** How to render it in Discord: "🙌" or "<:kudos:123>". */
    emojiDisplay: v.string(),
    /** CDN image for custom emoji, for the web. */
    emojiImageUrl: v.optional(v.string()),
    /** "everyone", or "roles": only `roleIds` + bot managers. */
    access: vTrackerAccess,
    roleIds: v.array(v.string()),
    allowSelf: v.boolean(),
    enabled: v.boolean(),
    createdAt: v.number(),
  })
    .index("by_guild", ["guildId"])
    .index("by_guild_key", ["guildId", "key"])
    .index("by_guild_emoji", ["guildId", "emoji"]),

  /** One row per counted reaction. Source of truth for rebuilding totals. */
  trackerEvents: defineTable({
    guildId: v.string(),
    trackerId: v.id("trackers"),
    messageId: v.string(),
    channelId: v.string(),
    reactorId: v.string(),
    targetId: v.string(),
    at: v.number(),
    /** The buckets this event was counted into, so removal undoes exactly that. */
    buckets: v.array(vBucket),
  })
    .index("by_tracker_message_reactor", ["trackerId", "messageId", "reactorId"])
    .index("by_tracker", ["trackerId", "at"]),

  /** Precomputed leaderboard rows: one per (tracker, period, bucket, user). */
  trackerTotals: defineTable({
    guildId: v.string(),
    trackerId: v.id("trackers"),
    period: vPeriod,
    bucket: v.string(),
    userId: v.string(),
    count: v.number(),
  })
    .index("by_board", ["trackerId", "period", "bucket", "count"])
    .index("by_board_user", ["trackerId", "period", "bucket", "userId"])
    .index("by_tracker", ["trackerId"]),

  // ------------------------------------------------------------- streams

  /** One row per followed streamer, shared by every guild that follows them. */
  streamSources: defineTable({
    platform: v.literal("twitch"),
    externalId: v.string(),
    login: v.string(),
    displayName: v.string(),
    avatarUrl: v.optional(v.string()),
    isLive: v.boolean(),
    lastLiveAt: v.optional(v.number()),
    /** EventSub subscription ids (stream.online + stream.offline). */
    eventSubIds: v.array(v.string()),
  }).index("by_platform_external", ["platform", "externalId"]),

  /** A guild following a streamer: where to post and whom to ping. */
  streamSubscriptions: defineTable({
    guildId: v.string(),
    sourceId: v.id("streamSources"),
    channelId: v.string(),
    pingRoleId: v.optional(v.string()),
    template: v.optional(v.string()),
    addedBy: v.string(),
    createdAt: v.number(),
  })
    .index("by_guild", ["guildId"])
    .index("by_source", ["sourceId"])
    .index("by_guild_source", ["guildId", "sourceId"]),

  /** Streams already announced, so retries and duplicates post once. */
  streamAnnouncements: defineTable({
    sourceId: v.id("streamSources"),
    streamId: v.string(),
    at: v.number(),
  }).index("by_source_stream", ["sourceId", "streamId"]),

  /** Cached Twitch app access token (single row). */
  twitchAuth: defineTable({
    accessToken: v.string(),
    expiresAt: v.number(),
  }),
});
