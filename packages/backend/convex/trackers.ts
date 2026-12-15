/**
 * Reaction trackers: kudos, bans, and anything else counted by emoji.
 */
import { v } from "convex/values";
import { internal } from "./_generated/api";
import type { Doc, Id } from "./_generated/dataModel";
import { internalMutation, type MutationCtx, type QueryCtx } from "./_generated/server";
import { vTrackerAccess } from "./schema";
import { audit } from "./lib/audit";
import { normalizeEmoji, parseEmoji } from "./lib/emoji";
import {
  botMutation,
  botQuery,
  fail,
  managerMutation,
  managerQuery,
  requireGuild,
} from "./lib/functions";
import { bucketsFor, type Bucket } from "./lib/periods";

const MAX_TRACKERS = 25;

export function publicTracker(t: Doc<"trackers">) {
  return {
    _id: t._id,
    key: t.key,
    name: t.name,
    emoji: t.emoji,
    emojiDisplay: t.emojiDisplay,
    emojiImageUrl: t.emojiImageUrl,
    access: t.access,
    roleIds: t.roleIds,
    allowSelf: t.allowSelf,
    enabled: t.enabled,
  };
}

/**
 * A tracker's key is also its slash command in Discord (/kudos, /bans), so it
 * can't take the name of a built-in command. Keep in sync with apps/bot.
 */
const RESERVED_KEYS = new Set([
  "ping",
  "dashboard",
  "leaderboard",
  "stats",
  "tracker",
  "trackers",
  "streams",
  "settings",
  "help",
]);

/** A unique, command-safe key for a tracker name. */
function keyFor(name: string, existing: Doc<"trackers">[], selfId?: Id<"trackers">) {
  const base = slugify(name);
  const taken = (key: string) =>
    RESERVED_KEYS.has(key) || existing.some((t) => t.key === key && t._id !== selfId);
  let key = base;
  for (let i = 2; taken(key); i++) key = `${base.slice(0, 29)}-${i}`;
  return key;
}

function slugify(name: string) {
  return (
    name
      .toLowerCase()
      .normalize("NFKD")
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-+|-+$/g, "")
      .slice(0, 32) || "tracker"
  );
}

async function trackersFor(ctx: { db: QueryCtx["db"] }, guildId: string) {
  return await ctx.db
    .query("trackers")
    .withIndex("by_guild", (q) => q.eq("guildId", guildId))
    .collect();
}

// ------------------------------------------------------------- config

export const list = managerQuery({
  args: {},
  handler: async (ctx, { guildId }) => {
    return (await trackersFor(ctx, guildId)).map(publicTracker);
  },
});

/**
 * For the bot: every active server's enabled trackers, which become per-server
 * slash commands. The bot subscribes to this, so dashboard edits show up in
 * Discord right away.
 */
export const commandsForBot = botQuery({
  args: {},
  handler: async (ctx) => {
    const guilds = (await ctx.db.query("guilds").collect()).filter((g) => g.active);
    return await Promise.all(
      guilds.map(async (g) => ({
        guildId: g.guildId,
        trackers: (await trackersFor(ctx, g.guildId))
          .filter((t) => t.enabled)
          .map((t) => ({ key: t.key, name: t.name, emojiDisplay: t.emojiDisplay })),
      })),
    );
  },
});

/** For the bot: leaderboard autocomplete etc. Anyone in the guild may see these. */
export const listForBot = botQuery({
  args: { guildId: v.string() },
  handler: async (ctx, { guildId }) => {
    return (await trackersFor(ctx, guildId)).map(publicTracker);
  },
});

function checkEmoji(input: string) {
  const parsed = parseEmoji(input);
  if (!parsed) {
    fail("INVALID", "That doesn't look like an emoji. Use a unicode emoji or one of this server's custom emoji.");
  }
  // Reacting with an animated emoji needs Discord Nitro, so most members couldn't use it.
  if (parsed.emojiDisplay.startsWith("<a:")) {
    fail("INVALID", "Animated emoji need Discord Nitro to react with, so pick a still one that everyone can use.");
  }
  return parsed;
}

export const create = managerMutation({
  args: {
    name: v.string(),
    emoji: v.string(),
    access: v.optional(vTrackerAccess),
    roleIds: v.optional(v.array(v.string())),
    allowSelf: v.optional(v.boolean()),
  },
  handler: async (ctx, { guildId, ...args }) => {
    const name = args.name.trim();
    if (name.length < 1 || name.length > 32) fail("INVALID", "Names must be 1-32 characters.");
    const existing = await trackersFor(ctx, guildId);
    if (existing.length >= MAX_TRACKERS) fail("LIMIT", `A server can have up to ${MAX_TRACKERS} trackers.`);
    const emoji = checkEmoji(args.emoji);
    const clash = existing.find((t) => t.emoji === emoji.emoji);
    if (clash) fail("CONFLICT", `${emoji.emojiDisplay} is already used by "${clash.name}".`);

    const key = keyFor(name, existing);

    const id = await ctx.db.insert("trackers", {
      guildId,
      key,
      name,
      ...emoji,
      access: args.access ?? "everyone",
      roleIds: args.roleIds ?? [],
      allowSelf: args.allowSelf ?? false,
      enabled: true,
      createdAt: Date.now(),
    });
    await audit(ctx, guildId, ctx.actor, "tracker.create", `${emoji.emojiDisplay} ${name}`);
    return publicTracker((await ctx.db.get(id))!);
  },
});

async function requireTracker(ctx: MutationCtx, guildId: string, trackerId: Id<"trackers">) {
  const tracker = await ctx.db.get(trackerId);
  if (!tracker || tracker.guildId !== guildId) fail("NOT_FOUND", "Tracker not found.");
  return tracker;
}

export const update = managerMutation({
  args: {
    trackerId: v.id("trackers"),
    name: v.optional(v.string()),
    emoji: v.optional(v.string()),
    access: v.optional(vTrackerAccess),
    roleIds: v.optional(v.array(v.string())),
    allowSelf: v.optional(v.boolean()),
    enabled: v.optional(v.boolean()),
  },
  handler: async (ctx, { guildId, trackerId, ...changes }) => {
    const tracker = await requireTracker(ctx, guildId, trackerId);
    const patch: Partial<Doc<"trackers">> = {};
    const notes: string[] = [];

    if (changes.name !== undefined && changes.name.trim() !== tracker.name) {
      const name = changes.name.trim();
      if (name.length < 1 || name.length > 32) fail("INVALID", "Names must be 1-32 characters.");
      patch.name = name;
      // The key (and so the /command) follows the name.
      const key = keyFor(name, await trackersFor(ctx, guildId), trackerId);
      if (key !== tracker.key) patch.key = key;
      notes.push(`name → ${name}`);
    }
    if (changes.emoji !== undefined) {
      const emoji = checkEmoji(changes.emoji);
      if (emoji.emoji !== tracker.emoji) {
        const clash = (await trackersFor(ctx, guildId)).find(
          (t) => t.emoji === emoji.emoji && t._id !== trackerId,
        );
        if (clash) fail("CONFLICT", `${emoji.emojiDisplay} is already used by "${clash.name}".`);
        Object.assign(patch, { emojiImageUrl: undefined, ...emoji });
        notes.push(`emoji → ${emoji.emojiDisplay}`);
      }
    }
    if (changes.access !== undefined && changes.access !== tracker.access) {
      patch.access = changes.access;
      notes.push(`access → ${changes.access}`);
    }
    if (changes.roleIds !== undefined) {
      patch.roleIds = [...new Set(changes.roleIds)].slice(0, 25);
      notes.push(`roles → ${patch.roleIds.length}`);
    }
    if (changes.allowSelf !== undefined && changes.allowSelf !== tracker.allowSelf) {
      patch.allowSelf = changes.allowSelf;
      notes.push(`self reactions → ${changes.allowSelf ? "count" : "ignored"}`);
    }
    if (changes.enabled !== undefined && changes.enabled !== tracker.enabled) {
      patch.enabled = changes.enabled;
      notes.push(changes.enabled ? "enabled" : "disabled");
    }
    if (notes.length === 0) return publicTracker(tracker);

    await ctx.db.patch(trackerId, patch);
    await audit(ctx, guildId, ctx.actor, "tracker.update", `${tracker.name}: ${notes.join(", ")}`);
    return publicTracker((await ctx.db.get(trackerId))!);
  },
});

export const remove = managerMutation({
  args: { trackerId: v.id("trackers") },
  handler: async (ctx, { guildId, trackerId }) => {
    const tracker = await requireTracker(ctx, guildId, trackerId);
    await ctx.db.delete(trackerId);
    await ctx.scheduler.runAfter(0, internal.trackers.purge, { trackerId });
    await audit(ctx, guildId, ctx.actor, "tracker.delete", `${tracker.emojiDisplay} ${tracker.name}`);
  },
});

// ----------------------------------------------------------- reactions

const vProfile = v.object({
  userId: v.string(),
  username: v.string(),
  displayName: v.string(),
  avatarUrl: v.optional(v.string()),
});

async function upsertProfile(ctx: MutationCtx, profile: typeof vProfile.type) {
  const existing = await ctx.db
    .query("discordUsers")
    .withIndex("by_userId", (q) => q.eq("userId", profile.userId))
    .unique();
  const row = { ...profile, updatedAt: Date.now() };
  if (!existing) await ctx.db.insert("discordUsers", row);
  else if (
    existing.displayName !== profile.displayName ||
    existing.username !== profile.username ||
    existing.avatarUrl !== profile.avatarUrl
  ) {
    await ctx.db.patch(existing._id, row);
  }
}

async function adjustTotals(
  ctx: MutationCtx,
  guildId: string,
  trackerId: Id<"trackers">,
  userId: string,
  buckets: Bucket[],
  delta: number,
) {
  for (const { period, bucket } of buckets) {
    const row = await ctx.db
      .query("trackerTotals")
      .withIndex("by_board_user", (q) =>
        q.eq("trackerId", trackerId).eq("period", period).eq("bucket", bucket).eq("userId", userId),
      )
      .unique();
    if (row) {
      const count = row.count + delta;
      if (count <= 0) await ctx.db.delete(row._id);
      else await ctx.db.patch(row._id, { count });
    } else if (delta > 0) {
      await ctx.db.insert("trackerTotals", { guildId, trackerId, period, bucket, userId, count: delta });
    }
  }
}

/**
 * A reaction was added. Counts it toward every enabled tracker using that
 * emoji, if the reactor is allowed to. Returns what was counted.
 */
export const recordReaction = botMutation({
  args: {
    guildId: v.string(),
    emoji: v.string(),
    messageId: v.string(),
    channelId: v.string(),
    reactor: v.object({
      userId: v.string(),
      isAdmin: v.boolean(),
      roleIds: v.array(v.string()),
    }),
    targetId: v.string(),
    profiles: v.array(vProfile),
  },
  handler: async (ctx, args) => {
    const guild = await requireGuild(ctx, args.guildId);
    if (!guild.active) return { counted: [] };
    const trackers = await ctx.db
      .query("trackers")
      .withIndex("by_guild_emoji", (q) =>
        q.eq("guildId", args.guildId).eq("emoji", normalizeEmoji(args.emoji)),
      )
      .collect();
    const isManager =
      args.reactor.isAdmin || args.reactor.roleIds.some((r) => guild.managerRoleIds.includes(r));

    const counted: string[] = [];
    for (const tracker of trackers) {
      if (!tracker.enabled) continue;
      if (!tracker.allowSelf && args.reactor.userId === args.targetId) continue;
      if (
        tracker.access === "roles" &&
        !isManager &&
        !args.reactor.roleIds.some((r) => tracker.roleIds.includes(r))
      ) {
        continue;
      }
      const duplicate = await ctx.db
        .query("trackerEvents")
        .withIndex("by_tracker_message_reactor", (q) =>
          q.eq("trackerId", tracker._id).eq("messageId", args.messageId).eq("reactorId", args.reactor.userId),
        )
        .unique();
      if (duplicate) continue;

      const at = Date.now();
      const buckets = bucketsFor(at, guild.timezone, guild.weekStart);
      await ctx.db.insert("trackerEvents", {
        guildId: args.guildId,
        trackerId: tracker._id,
        messageId: args.messageId,
        channelId: args.channelId,
        reactorId: args.reactor.userId,
        targetId: args.targetId,
        at,
        buckets,
      });
      await adjustTotals(ctx, args.guildId, tracker._id, args.targetId, buckets, 1);
      counted.push(tracker.name);
    }
    if (counted.length > 0) {
      for (const profile of args.profiles) await upsertProfile(ctx, profile);
    }
    return { counted };
  },
});

/** A reaction was removed: undo exactly what it counted. */
export const removeReaction = botMutation({
  args: {
    guildId: v.string(),
    emoji: v.string(),
    messageId: v.string(),
    reactorId: v.string(),
  },
  handler: async (ctx, args) => {
    const trackers = await ctx.db
      .query("trackers")
      .withIndex("by_guild_emoji", (q) =>
        q.eq("guildId", args.guildId).eq("emoji", normalizeEmoji(args.emoji)),
      )
      .collect();
    let removed = 0;
    for (const tracker of trackers) {
      const event = await ctx.db
        .query("trackerEvents")
        .withIndex("by_tracker_message_reactor", (q) =>
          q.eq("trackerId", tracker._id).eq("messageId", args.messageId).eq("reactorId", args.reactorId),
        )
        .unique();
      if (!event) continue;
      await adjustTotals(ctx, args.guildId, tracker._id, event.targetId, event.buckets, -1);
      await ctx.db.delete(event._id);
      removed++;
    }
    return { removed };
  },
});

/** Every reaction on a message was cleared (or the message deleted by a mod). */
export const removeMessageReactions = botMutation({
  args: { guildId: v.string(), messageId: v.string(), emoji: v.optional(v.string()) },
  handler: async (ctx, args) => {
    const trackers = (
      await ctx.db
        .query("trackers")
        .withIndex("by_guild", (q) => q.eq("guildId", args.guildId))
        .collect()
    ).filter((t) => args.emoji === undefined || t.emoji === normalizeEmoji(args.emoji));
    let removed = 0;
    for (const tracker of trackers) {
      const events = await ctx.db
        .query("trackerEvents")
        .withIndex("by_tracker_message_reactor", (q) =>
          q.eq("trackerId", tracker._id).eq("messageId", args.messageId),
        )
        .collect();
      for (const event of events) {
        await adjustTotals(ctx, args.guildId, tracker._id, event.targetId, event.buckets, -1);
        await ctx.db.delete(event._id);
        removed++;
      }
    }
    return { removed };
  },
});

// ---------------------------------------------------- maintenance jobs

const PAGE = 200;

/** Delete a removed tracker's events and totals, in batches. */
export const purge = internalMutation({
  args: { trackerId: v.id("trackers") },
  handler: async (ctx, { trackerId }) => {
    const totals = await ctx.db
      .query("trackerTotals")
      .withIndex("by_tracker", (q) => q.eq("trackerId", trackerId))
      .take(PAGE);
    const events = await ctx.db
      .query("trackerEvents")
      .withIndex("by_tracker", (q) => q.eq("trackerId", trackerId))
      .take(PAGE);
    for (const row of [...totals, ...events]) await ctx.db.delete(row._id);
    if (totals.length === PAGE || events.length === PAGE) {
      await ctx.scheduler.runAfter(0, internal.trackers.purge, { trackerId });
    }
  },
});

/** Recount every tracker in a guild (after a timezone / week start change). */
export const rebuildGuild = internalMutation({
  args: { guildId: v.string() },
  handler: async (ctx, { guildId }) => {
    const trackers = await ctx.db
      .query("trackers")
      .withIndex("by_guild", (q) => q.eq("guildId", guildId))
      .collect();
    for (const tracker of trackers) {
      await ctx.scheduler.runAfter(0, internal.trackers.rebuildTracker, {
        trackerId: tracker._id,
        phase: "clear",
      });
    }
  },
});

export const rebuildTracker = internalMutation({
  args: {
    trackerId: v.id("trackers"),
    phase: v.union(v.literal("clear"), v.literal("count")),
    cursor: v.optional(v.union(v.string(), v.null())),
  },
  handler: async (ctx, { trackerId, phase, cursor }) => {
    const tracker = await ctx.db.get(trackerId);
    if (!tracker) return;
    if (phase === "clear") {
      const totals = await ctx.db
        .query("trackerTotals")
        .withIndex("by_tracker", (q) => q.eq("trackerId", trackerId))
        .take(PAGE);
      for (const row of totals) await ctx.db.delete(row._id);
      await ctx.scheduler.runAfter(0, internal.trackers.rebuildTracker, {
        trackerId,
        phase: totals.length === PAGE ? "clear" : "count",
        cursor: null,
      });
      return;
    }
    const guild = await requireGuild(ctx, tracker.guildId);
    const page = await ctx.db
      .query("trackerEvents")
      .withIndex("by_tracker", (q) => q.eq("trackerId", trackerId))
      .paginate({ cursor: cursor ?? null, numItems: PAGE });
    for (const event of page.page) {
      const buckets = bucketsFor(event.at, guild.timezone, guild.weekStart);
      await ctx.db.patch(event._id, { buckets });
      await adjustTotals(ctx, tracker.guildId, trackerId, event.targetId, buckets, 1);
    }
    if (!page.isDone) {
      await ctx.scheduler.runAfter(0, internal.trackers.rebuildTracker, {
        trackerId,
        phase: "count",
        cursor: page.continueCursor,
      });
    }
  },
});
