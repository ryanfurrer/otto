/**
 * Trackers: counters with leaderboards. Reaction trackers count an emoji
 * (kudos, bans); phrase trackers count messages containing some text.
 */
import { v } from "convex/values";
import { internal } from "./_generated/api";
import type { Doc, Id } from "./_generated/dataModel";
import { internalMutation, type MutationCtx, type QueryCtx } from "./_generated/server";
import { vAnnounce, vChannelMode, vTrackerAccess, vTrackerKind } from "./schema";
import { checkAnnounceTemplate } from "./lib/announce";
import { countsInChannel, MAX_FILTER_CHANNELS, type ChannelMode } from "./lib/channels";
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
import { PHRASE_MAX, PHRASE_MIN } from "./lib/phrase";

const MAX_TRACKERS = 25;

export type TrackerKind = "reaction" | "phrase";

export function trackerKind(t: Doc<"trackers">): TrackerKind {
  return t.kind ?? "reaction";
}

export function publicTracker(t: Doc<"trackers">) {
  return {
    _id: t._id,
    key: t.key,
    name: t.name,
    kind: trackerKind(t),
    phrase: t.phrase,
    matchCase: t.matchCase ?? false,
    emoji: t.emoji,
    emojiDisplay: t.emojiDisplay,
    emojiImageUrl: t.emojiImageUrl,
    access: t.access,
    roleIds: t.roleIds,
    allowSelf: t.allowSelf,
    channelMode: t.channelMode ?? "all",
    channelIds: t.channelIds ?? [],
    announce: t.announce ?? null,
    announceError: t.announceError,
    enabled: t.enabled,
  };
}

/** Check announcement settings from a form or command. */
function checkAnnounce(announce: { channelId: string; template: string; rescindTemplate?: string; ping: boolean }) {
  if (!/^\d{17,20}$/.test(announce.channelId)) fail("INVALID", "Pick a channel for announcements.");
  const template = checkAnnounceTemplate(announce.template);
  if (!template.ok) fail("INVALID", template.error);
  let rescindTemplate: string | undefined;
  if (announce.rescindTemplate !== undefined) {
    const checked = checkAnnounceTemplate(announce.rescindTemplate);
    if (!checked.ok) fail("INVALID", checked.error.replace("announcement message", "take-back message"));
    rescindTemplate = checked.template;
  }
  return {
    channelId: announce.channelId,
    template: template.template,
    ...(rescindTemplate !== undefined ? { rescindTemplate } : {}),
    ping: announce.ping,
  };
}

/** Check a channel filter from a form or command. */
function checkChannels(mode: ChannelMode, ids: string[] | undefined) {
  const channelIds = [...new Set(ids ?? [])];
  if (channelIds.some((id) => !/^\d{17,20}$/.test(id))) fail("INVALID", "That isn't a channel.");
  if (channelIds.length > MAX_FILTER_CHANNELS) {
    fail("LIMIT", `A tracker can list up to ${MAX_FILTER_CHANNELS} channels.`);
  }
  if (mode !== "all" && channelIds.length === 0) fail("INVALID", "Pick at least one channel.");
  return { channelMode: mode, channelIds: mode === "all" ? [] : channelIds };
}

function describeChannels(mode: ChannelMode, ids: string[]) {
  if (mode === "all") return "all channels";
  return `${mode === "only" ? "only" : "all except"} ${ids.length} channel${ids.length === 1 ? "" : "s"}`;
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

export async function trackersFor(ctx: { db: QueryCtx["db"] }, guildId: string) {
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

/** How much a tracker has counted, for its dashboard page. */
export const summary = managerQuery({
  args: { trackerId: v.id("trackers") },
  handler: async (ctx, { guildId, trackerId }) => {
    await requireTracker(ctx, guildId, trackerId);
    const rows = await ctx.db
      .query("trackerTotals")
      .withIndex("by_board", (q) => q.eq("trackerId", trackerId).eq("period", "all").eq("bucket", "all"))
      .collect();
    const counted = rows.filter((r) => r.count > 0);
    return { total: counted.reduce((sum, r) => sum + r.count, 0), people: counted.length };
  },
});

/**
 * For the bot: every active server's enabled trackers. They become per-server
 * slash commands, and phrase trackers tell the bot what to look for in
 * messages. The bot subscribes to this, so dashboard edits apply right away.
 */
export const liveForBot = botQuery({
  args: {},
  handler: async (ctx) => {
    const guilds = (await ctx.db.query("guilds").collect()).filter((g) => g.active);
    return await Promise.all(
      guilds.map(async (g) => ({
        guildId: g.guildId,
        trackers: (await trackersFor(ctx, g.guildId))
          .filter((t) => t.enabled)
          .map((t) => ({
            id: t._id,
            key: t.key,
            name: t.name,
            emojiDisplay: t.emojiDisplay,
            kind: trackerKind(t),
            phrase: t.phrase,
            matchCase: t.matchCase ?? false,
          })),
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

/** Reaction trackers can't share an emoji: a reaction has to mean one thing. */
function checkEmojiFree(
  existing: Doc<"trackers">[],
  emoji: { emoji: string; emojiDisplay: string },
  selfId?: Id<"trackers">,
) {
  const clash = existing.find(
    (t) => trackerKind(t) === "reaction" && t.emoji === emoji.emoji && t._id !== selfId,
  );
  if (clash) fail("CONFLICT", `${emoji.emojiDisplay} is already used by "${clash.name}".`);
}

function checkPhrase(existing: Doc<"trackers">[], input: string, selfId?: Id<"trackers">) {
  const phrase = input.trim().replace(/\s+/g, " ");
  if (phrase.length < PHRASE_MIN || phrase.length > PHRASE_MAX) {
    fail("INVALID", `Phrases must be ${PHRASE_MIN}-${PHRASE_MAX} characters.`);
  }
  const clash = existing.find(
    (t) => t.phrase?.toLowerCase() === phrase.toLowerCase() && t._id !== selfId,
  );
  if (clash) fail("CONFLICT", `"${phrase}" is already tracked by "${clash.name}".`);
  return phrase;
}

export const create = managerMutation({
  args: {
    name: v.string(),
    /** Reaction trackers: the emoji to count. Phrase trackers: the emoji shown with the name. */
    emoji: v.string(),
    kind: v.optional(vTrackerKind),
    phrase: v.optional(v.string()),
    matchCase: v.optional(v.boolean()),
    access: v.optional(vTrackerAccess),
    roleIds: v.optional(v.array(v.string())),
    allowSelf: v.optional(v.boolean()),
    channelMode: v.optional(vChannelMode),
    channelIds: v.optional(v.array(v.string())),
  },
  handler: async (ctx, { guildId, ...args }) => {
    const name = args.name.trim();
    if (name.length < 1 || name.length > 32) fail("INVALID", "Names must be 1-32 characters.");
    const existing = await trackersFor(ctx, guildId);
    if (existing.length >= MAX_TRACKERS) fail("LIMIT", `A server can have up to ${MAX_TRACKERS} trackers.`);
    const kind = args.kind ?? "reaction";
    const emoji = checkEmoji(args.emoji);
    let phrase: string | undefined;
    if (kind === "reaction") {
      checkEmojiFree(existing, emoji);
    } else {
      if (args.phrase === undefined) fail("INVALID", "Phrase trackers need a phrase to look for.");
      phrase = checkPhrase(existing, args.phrase);
    }

    const id = await ctx.db.insert("trackers", {
      guildId,
      key: keyFor(name, existing),
      name,
      kind,
      ...(kind === "phrase" ? { phrase, matchCase: args.matchCase ?? false } : {}),
      ...emoji,
      // Phrase trackers count whoever says it.
      access: kind === "reaction" ? (args.access ?? "everyone") : "everyone",
      roleIds: kind === "reaction" ? (args.roleIds ?? []) : [],
      allowSelf: kind === "reaction" ? (args.allowSelf ?? false) : true,
      ...checkChannels(args.channelMode ?? "all", args.channelIds),
      enabled: true,
      createdAt: Date.now(),
    });
    await audit(
      ctx,
      guildId,
      ctx.actor,
      "tracker.create",
      kind === "phrase" ? `${emoji.emojiDisplay} ${name} ("${phrase}")` : `${emoji.emojiDisplay} ${name}`,
    );
    return publicTracker((await ctx.db.get(id))!);
  },
});

async function requireTracker(ctx: QueryCtx, guildId: string, trackerId: Id<"trackers">) {
  const tracker = await ctx.db.get(trackerId);
  if (!tracker || tracker.guildId !== guildId) fail("NOT_FOUND", "Tracker not found.");
  return tracker;
}

export const update = managerMutation({
  args: {
    trackerId: v.id("trackers"),
    name: v.optional(v.string()),
    emoji: v.optional(v.string()),
    phrase: v.optional(v.string()),
    matchCase: v.optional(v.boolean()),
    access: v.optional(vTrackerAccess),
    roleIds: v.optional(v.array(v.string())),
    allowSelf: v.optional(v.boolean()),
    channelMode: v.optional(vChannelMode),
    channelIds: v.optional(v.array(v.string())),
    /** Reaction trackers: announce each counted reaction. `null` turns it off. */
    announce: v.optional(v.union(v.null(), vAnnounce)),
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
        if (trackerKind(tracker) === "reaction") {
          checkEmojiFree(await trackersFor(ctx, guildId), emoji, trackerId);
        }
        Object.assign(patch, { emojiImageUrl: undefined, ...emoji });
        notes.push(`emoji → ${emoji.emojiDisplay}`);
      }
    }
    if (trackerKind(tracker) === "phrase") {
      if (changes.phrase !== undefined) {
        const phrase = checkPhrase(await trackersFor(ctx, guildId), changes.phrase, trackerId);
        if (phrase !== tracker.phrase) {
          patch.phrase = phrase;
          notes.push(`phrase → "${phrase}"`);
        }
      }
      if (changes.matchCase !== undefined && changes.matchCase !== (tracker.matchCase ?? false)) {
        patch.matchCase = changes.matchCase;
        notes.push(changes.matchCase ? "match case" : "ignore case");
      }
      // Access rules are about who reacts, so they don't apply to phrases.
      delete changes.access;
      delete changes.roleIds;
      delete changes.allowSelf;
      delete changes.announce;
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
    if (changes.channelMode !== undefined || changes.channelIds !== undefined) {
      const channels = checkChannels(
        changes.channelMode ?? tracker.channelMode ?? "all",
        changes.channelIds ?? tracker.channelIds,
      );
      const before = { mode: tracker.channelMode ?? "all", ids: tracker.channelIds ?? [] };
      if (channels.channelMode !== before.mode || channels.channelIds.join() !== before.ids.join()) {
        Object.assign(patch, channels);
        notes.push(`channels → ${describeChannels(channels.channelMode, channels.channelIds)}`);
      }
    }
    if (changes.announce !== undefined) {
      const next = changes.announce === null ? undefined : checkAnnounce(changes.announce);
      if (JSON.stringify(next) !== JSON.stringify(tracker.announce)) {
        patch.announce = next;
        // A new channel or message deserves a fresh start.
        patch.announceError = undefined;
        notes.push(next ? `announcements → <#${next.channelId}>${next.ping ? " (pings)" : ""}` : "announcements off");
      }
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

export const vProfile = v.object({
  userId: v.string(),
  username: v.string(),
  displayName: v.string(),
  avatarUrl: v.optional(v.string()),
});

export async function upsertProfile(
  ctx: MutationCtx,
  profile: typeof vProfile.type,
  { overwrite = true } = {},
) {
  const existing = await ctx.db
    .query("discordUsers")
    .withIndex("by_userId", (q) => q.eq("userId", profile.userId))
    .unique();
  const row = { ...profile, updatedAt: Date.now() };
  if (!existing) await ctx.db.insert("discordUsers", row);
  else if (
    overwrite &&
    (existing.displayName !== profile.displayName ||
      existing.username !== profile.username ||
      existing.avatarUrl !== profile.avatarUrl)
  ) {
    await ctx.db.patch(existing._id, row);
  }
}

export async function adjustTotals(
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
    /** The channel, then its parent and category, for channel filters. Missing = just `channelId`. */
    channelPath: v.optional(v.array(v.string())),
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
      if (!tracker.enabled || trackerKind(tracker) !== "reaction") continue;
      if (!countsInChannel(tracker, args.channelPath ?? [args.channelId])) continue;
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
      if (tracker.announce) {
        await ctx.scheduler.runAfter(0, internal.announcements.send, {
          trackerId: tracker._id,
          guildId: args.guildId,
          channelId: args.channelId,
          messageId: args.messageId,
          reactorId: args.reactor.userId,
          targetId: args.targetId,
        });
      }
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
      if (trackerKind(tracker) !== "reaction") continue;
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
      if (tracker.announce && tracker.enabled) {
        await ctx.scheduler.runAfter(0, internal.announcements.send, {
          trackerId: tracker._id,
          guildId: args.guildId,
          channelId: event.channelId,
          messageId: args.messageId,
          reactorId: args.reactorId,
          targetId: event.targetId,
          kind: "rescind",
        });
      }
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
    ).filter(
      (t) =>
        trackerKind(t) === "reaction" &&
        (args.emoji === undefined || t.emoji === normalizeEmoji(args.emoji)),
    );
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

// ------------------------------------------------------------- phrases

/**
 * The bot saw a message that was posted, edited or deleted in a server with
 * phrase trackers. `trackerIds` are the phrase trackers it matches now (the
 * bot does the matching, so message text never leaves the bot). Counts new
 * matches and uncounts trackers the message no longer matches.
 */
export const setPhraseMatches = botMutation({
  args: {
    guildId: v.string(),
    messageId: v.string(),
    channelId: v.string(),
    /** The channel, then its parent and category, for channel filters. Missing = just `channelId`. */
    channelPath: v.optional(v.array(v.string())),
    /** When the message was posted. */
    at: v.number(),
    /** Trackers whose phrase the text matches, wherever it was posted. */
    trackerIds: v.array(v.id("trackers")),
    /** Who wrote it. Only needed when something matches. */
    author: v.optional(vProfile),
  },
  handler: async (ctx, args) => {
    const guild = await requireGuild(ctx, args.guildId);
    if (!guild.active) return { counted: [], removed: 0 };
    const phraseTrackers = (await trackersFor(ctx, args.guildId)).filter(
      (t) => trackerKind(t) === "phrase",
    );
    const counted: string[] = [];
    let removed = 0;
    for (const tracker of phraseTrackers) {
      const existing = await ctx.db
        .query("trackerEvents")
        .withIndex("by_tracker_message_reactor", (q) =>
          q.eq("trackerId", tracker._id).eq("messageId", args.messageId),
        )
        .first();
      const saysIt = args.trackerIds.includes(tracker._id);
      // The channel filter only decides what gets counted. A message that stops
      // matching (edited or deleted) is still uncounted wherever it is.
      const matches = tracker.enabled && saysIt && countsInChannel(tracker, args.channelPath ?? [args.channelId]);
      if (matches && !existing && args.author) {
        const buckets = bucketsFor(args.at, guild.timezone, guild.weekStart);
        await ctx.db.insert("trackerEvents", {
          guildId: args.guildId,
          trackerId: tracker._id,
          messageId: args.messageId,
          channelId: args.channelId,
          reactorId: args.author.userId,
          targetId: args.author.userId,
          at: args.at,
          buckets,
        });
        await adjustTotals(ctx, args.guildId, tracker._id, args.author.userId, buckets, 1);
        counted.push(tracker.name);
      } else if (!saysIt && existing && tracker.enabled) {
        // Edited so it no longer matches, or deleted. (Disabled trackers keep their counts.)
        await adjustTotals(ctx, args.guildId, tracker._id, existing.targetId, existing.buckets, -1);
        await ctx.db.delete(existing._id);
        removed++;
      }
    }
    if (counted.length > 0 && args.author) await upsertProfile(ctx, args.author);
    return { counted, removed };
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
    const backfills = await ctx.db
      .query("backfills")
      .withIndex("by_tracker", (q) => q.eq("trackerId", trackerId))
      .take(PAGE);
    for (const row of [...totals, ...events, ...backfills]) await ctx.db.delete(row._id);
    if (totals.length === PAGE || events.length === PAGE || backfills.length === PAGE) {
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
