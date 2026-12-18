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
import { normalizeEmoji, parseEmoji, type ParsedEmoji } from "./lib/emoji";
import { countReaction, vEmojiInfo } from "./lib/emojiStats";
import {
  botMutation,
  botQuery,
  fail,
  managerMutation,
  managerQuery,
  requireGuild,
} from "./lib/functions";
import { bucketsFor, type Bucket } from "./lib/periods";
import { checkPattern } from "./lib/pattern";
import { PHRASE_MAX, PHRASE_MIN } from "./lib/phrase";
import {
  cleanTestMessage,
  DESCRIPTION_MAX,
  MAX_EMOJIS,
  MAX_PHRASES,
  MAX_TEST_MESSAGES,
  TEST_MESSAGE_MAX,
  type TestMessage,
} from "./lib/trackerLists";

export const MAX_TRACKERS = 25;

export type TrackerKind = "reaction" | "phrase";

export function trackerKind(t: Doc<"trackers">): TrackerKind {
  return t.kind ?? "reaction";
}

/** The emoji a tracker counts (reaction trackers) or shows (phrase trackers), first one first. */
export function trackerEmojis(t: Doc<"trackers">): ParsedEmoji[] {
  const first: ParsedEmoji = { emoji: t.emoji, emojiDisplay: t.emojiDisplay };
  if (t.emojiImageUrl) first.emojiImageUrl = t.emojiImageUrl;
  return trackerKind(t) === "reaction" ? [first, ...(t.extraEmojis ?? [])] : [first];
}

/** The phrases a phrase tracker counts, first one first. Empty for reaction trackers and pattern-only ones. */
export function trackerPhrases(t: Doc<"trackers">): string[] {
  return t.phrase ? [t.phrase, ...(t.extraPhrases ?? [])] : [];
}

/** Store a list of emoji: the first in the top-level fields, the rest in `extraEmojis`. */
function emojiFields([first, ...rest]: ParsedEmoji[]) {
  return {
    emoji: first.emoji,
    emojiDisplay: first.emojiDisplay,
    emojiImageUrl: first.emojiImageUrl,
    extraEmojis: rest.length > 0 ? rest : undefined,
  };
}

/** A phrase tracker's phrases as stored. A tracker with only a pattern has none. */
function phraseFields([first, ...rest]: string[]) {
  return { phrase: first, extraPhrases: rest.length > 0 ? rest : undefined };
}

const NOTHING_TO_LOOK_FOR = "Phrase trackers need a phrase or a pattern to look for.";

/** How a phrase tracker's rule reads in the audit log: `"ayo wtf", /bru+h/`. */
function matchNote(phrases: string[], pattern: string | undefined) {
  return [phrases.length > 0 ? quoted(phrases) : "", pattern !== undefined ? `/${pattern}/` : ""]
    .filter(Boolean)
    .join(", ");
}

export function publicTracker(t: Doc<"trackers">) {
  return {
    _id: t._id,
    key: t.key,
    name: t.name,
    description: t.description,
    kind: trackerKind(t),
    phrase: t.phrase,
    phrases: trackerPhrases(t),
    /** Phrase trackers: a regular expression they look for, beside or instead of phrases. */
    pattern: t.pattern ?? null,
    /** Phrase trackers: messages the dashboard's tester tries, with whether each should count. */
    testMessages: t.testMessages ?? [],
    emojis: trackerEmojis(t),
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
function checkAnnounce(announce: {
  channelId: string
  template: string
  rescindTemplate?: string
  ping: boolean
  quote?: boolean
}) {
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
    ...(announce.quote ? { quote: true } : {}),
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
  "summarize",
  "auto-summary",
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
            phrases: trackerPhrases(t),
            pattern: t.pattern ?? null,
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

/**
 * Check a reaction tracker's emoji list. Reaction trackers can't share an
 * emoji: a reaction has to mean one thing.
 */
function checkEmojis(existing: Doc<"trackers">[], inputs: string[], selfId?: Id<"trackers">) {
  const emojis: ParsedEmoji[] = [];
  for (const input of inputs) {
    const emoji = checkEmoji(input);
    if (!emojis.some((e) => e.emoji === emoji.emoji)) emojis.push(emoji);
  }
  if (emojis.length === 0) fail("INVALID", "Pick at least one emoji.");
  if (emojis.length > MAX_EMOJIS) fail("LIMIT", `A tracker can count up to ${MAX_EMOJIS} emoji.`);
  for (const emoji of emojis) {
    const clash = existing.find(
      (t) =>
        t._id !== selfId &&
        trackerKind(t) === "reaction" &&
        trackerEmojis(t).some((e) => e.emoji === emoji.emoji),
    );
    if (clash) fail("CONFLICT", `${emoji.emojiDisplay} is already used by "${clash.name}".`);
  }
  return emojis;
}

/**
 * Check a phrase tracker's phrase list. Two trackers can't count the same
 * phrase. It can be empty when the tracker has a pattern; callers check that.
 */
function checkPhrases(existing: Doc<"trackers">[], inputs: string[], selfId?: Id<"trackers">) {
  const phrases: string[] = [];
  for (const input of inputs) {
    const phrase = input.trim().replace(/\s+/g, " ");
    if (phrase.length === 0) continue;
    if (phrase.length < PHRASE_MIN || phrase.length > PHRASE_MAX) {
      fail("INVALID", `Phrases must be ${PHRASE_MIN}-${PHRASE_MAX} characters.`);
    }
    if (!phrases.some((p) => p.toLowerCase() === phrase.toLowerCase())) phrases.push(phrase);
  }
  if (phrases.length > MAX_PHRASES) fail("LIMIT", `A tracker can look for up to ${MAX_PHRASES} phrases.`);
  for (const phrase of phrases) {
    const clash = existing.find(
      (t) => t._id !== selfId && trackerPhrases(t).some((p) => p.toLowerCase() === phrase.toLowerCase()),
    );
    if (clash) fail("CONFLICT", `"${phrase}" is already tracked by "${clash.name}".`);
  }
  return phrases;
}

/**
 * Check a phrase tracker's pattern: it has to be valid and safe to run on
 * every message (lib/pattern.ts). Two trackers can't use the same pattern.
 */
function checkTrackerPattern(existing: Doc<"trackers">[], input: string, matchCase: boolean, selfId?: Id<"trackers">) {
  const checked = checkPattern(input, matchCase);
  if (!checked.ok) fail("INVALID", checked.error);
  const clash = existing.find((t) => t._id !== selfId && t.pattern === checked.pattern);
  if (clash) fail("CONFLICT", `"${clash.name}" already looks for that pattern.`);
  return checked.pattern;
}

export const vTestMessage = v.object({ text: v.string(), shouldCount: v.boolean() });

/**
 * Check a phrase tracker's test messages: tidied, without repeats, each up
 * to `TEST_MESSAGE_MAX` characters and up to `MAX_TEST_MESSAGES` of them.
 */
function checkTestMessages(inputs: TestMessage[]): TestMessage[] {
  const messages: TestMessage[] = [];
  for (const input of inputs) {
    const text = cleanTestMessage(input.text);
    if (!text || messages.some((m) => m.text === text)) continue;
    if (text.length > TEST_MESSAGE_MAX) fail("INVALID", `Test messages can be up to ${TEST_MESSAGE_MAX} characters.`);
    messages.push({ text, shouldCount: input.shouldCount });
  }
  if (messages.length > MAX_TEST_MESSAGES) fail("LIMIT", `A tracker can keep up to ${MAX_TEST_MESSAGES} test messages.`);
  return messages;
}

/** Tidy a description. Empty means none. */
function checkDescription(input: string) {
  const description = input.trim().replace(/\s+/g, " ");
  if (description.length > DESCRIPTION_MAX) {
    fail("INVALID", `Descriptions can be up to ${DESCRIPTION_MAX} characters.`);
  }
  return description || undefined;
}

const quoted = (phrases: string[]) => phrases.map((p) => `"${p}"`).join(", ");
const displayed = (emojis: ParsedEmoji[]) => emojis.map((e) => e.emojiDisplay).join(" ");

export const create = managerMutation({
  args: {
    name: v.string(),
    description: v.optional(v.string()),
    /** Reaction trackers: the emoji to count. Phrase trackers: the emoji shown with the name. */
    emoji: v.optional(v.string()),
    /** Reaction trackers: every emoji to count, first one shown with the name. Replaces `emoji`. */
    emojis: v.optional(v.array(v.string())),
    kind: v.optional(vTrackerKind),
    phrase: v.optional(v.string()),
    /** Phrase trackers: every phrase to count. Replaces `phrase`. */
    phrases: v.optional(v.array(v.string())),
    /** Phrase trackers: a regular expression to look for, with or without phrases. */
    pattern: v.optional(v.string()),
    /** Phrase trackers: messages for the dashboard's tester. */
    testMessages: v.optional(v.array(vTestMessage)),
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
    const emojis =
      kind === "reaction"
        ? checkEmojis(existing, args.emojis ?? (args.emoji !== undefined ? [args.emoji] : []))
        : [checkEmoji(args.emoji ?? "💬")];
    const phrases =
      kind === "phrase" ? checkPhrases(existing, args.phrases ?? (args.phrase !== undefined ? [args.phrase] : [])) : [];
    const pattern =
      kind === "phrase" && args.pattern?.trim()
        ? checkTrackerPattern(existing, args.pattern, args.matchCase ?? false)
        : undefined;
    if (kind === "phrase" && phrases.length === 0 && pattern === undefined) fail("INVALID", NOTHING_TO_LOOK_FOR);
    const testMessages = kind === "phrase" && args.testMessages ? checkTestMessages(args.testMessages) : [];

    const id = await ctx.db.insert("trackers", {
      guildId,
      key: keyFor(name, existing),
      name,
      description: args.description === undefined ? undefined : checkDescription(args.description),
      kind,
      ...(kind === "phrase"
        ? {
            ...phraseFields(phrases),
            pattern,
            testMessages: testMessages.length > 0 ? testMessages : undefined,
            matchCase: args.matchCase ?? false,
          }
        : {}),
      ...emojiFields(emojis),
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
      kind === "phrase"
        ? `${emojis[0].emojiDisplay} ${name} (${matchNote(phrases, pattern)})`
        : `${displayed(emojis)} ${name}`,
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
    /** An empty string removes it. */
    description: v.optional(v.string()),
    /** Reaction trackers: the new first emoji (the others stay). Phrase trackers: the emoji shown. */
    emoji: v.optional(v.string()),
    /** Reaction trackers: every emoji to count, first one shown with the name. */
    emojis: v.optional(v.array(v.string())),
    /** Phrase trackers: the new first phrase (the others stay). */
    phrase: v.optional(v.string()),
    /** Phrase trackers: every phrase to count. Empty removes them, if there's a pattern. */
    phrases: v.optional(v.array(v.string())),
    /** Phrase trackers: a regular expression to look for. An empty string removes it, if there are phrases. */
    pattern: v.optional(v.string()),
    /** Phrase trackers: the whole list of test messages. Empty removes them all. */
    testMessages: v.optional(v.array(vTestMessage)),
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
    if (changes.description !== undefined) {
      const description = checkDescription(changes.description);
      if (description !== tracker.description) {
        patch.description = description;
        notes.push(description ? "description updated" : "description removed");
      }
    }
    if (trackerKind(tracker) === "reaction") {
      const current = trackerEmojis(tracker);
      const inputs =
        changes.emojis ??
        (changes.emoji !== undefined
          ? [changes.emoji, ...current.slice(1).map((e) => e.emojiDisplay)]
          : undefined);
      if (inputs !== undefined) {
        const emojis = checkEmojis(await trackersFor(ctx, guildId), inputs, trackerId);
        if (displayed(emojis) !== displayed(current)) {
          Object.assign(patch, emojiFields(emojis));
          notes.push(`emoji → ${displayed(emojis)}`);
        }
      }
    } else if (changes.emoji !== undefined) {
      const emoji = checkEmoji(changes.emoji);
      if (emoji.emoji !== tracker.emoji) {
        Object.assign(patch, { emojiImageUrl: undefined, ...emoji });
        notes.push(`emoji → ${emoji.emojiDisplay}`);
      }
    }
    if (trackerKind(tracker) === "phrase") {
      const current = trackerPhrases(tracker);
      const inputs =
        changes.phrases ?? (changes.phrase !== undefined ? [changes.phrase, ...current.slice(1)] : undefined);
      const matchCase = changes.matchCase ?? tracker.matchCase ?? false;
      const phrases = inputs !== undefined ? checkPhrases(await trackersFor(ctx, guildId), inputs, trackerId) : current;
      let pattern = tracker.pattern;
      if (changes.pattern !== undefined) {
        pattern = changes.pattern.trim()
          ? checkTrackerPattern(await trackersFor(ctx, guildId), changes.pattern, matchCase, trackerId)
          : undefined;
      } else if (pattern !== undefined && changes.matchCase !== undefined) {
        // Matching case changes how the pattern reads, so check it again.
        checkTrackerPattern(await trackersFor(ctx, guildId), pattern, matchCase, trackerId);
      }
      if (phrases.length === 0 && pattern === undefined) fail("INVALID", NOTHING_TO_LOOK_FOR);
      if (quoted(phrases) !== quoted(current)) {
        Object.assign(patch, phraseFields(phrases));
        if (phrases.length === 0) notes.push("phrases removed");
        else notes.push(`${phrases.length === 1 ? "phrase" : "phrases"} → ${quoted(phrases)}`);
      }
      if (pattern !== tracker.pattern) {
        patch.pattern = pattern;
        notes.push(pattern !== undefined ? `pattern → /${pattern}/` : "pattern removed");
      }
      if (changes.testMessages !== undefined) {
        const testMessages = checkTestMessages(changes.testMessages);
        if (JSON.stringify(testMessages) !== JSON.stringify(tracker.testMessages ?? [])) {
          patch.testMessages = testMessages.length > 0 ? testMessages : undefined;
          notes.push(`test messages → ${testMessages.length}`);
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
        notes.push(
          next
            ? `announcements → <#${next.channelId}>${next.ping ? " (pings)" : ""}${next.quote ? " (quotes)" : ""}`
            : "announcements off",
        );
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

/** Changes to a row's per-emoji counts, by emoji match key. */
export type EmojiDeltas = Record<string, number>;

/** `n` for each emoji: the deltas for one event's emoji. */
export function eachEmoji(emojis: string[], n: number): EmojiDeltas {
  return Object.fromEntries(emojis.map((e) => [e, n]));
}

type EmojiCount = { emoji: string; count: number };

/** Apply deltas to a row's per-emoji counts, dropping any that reach zero. */
export function applyEmojiDeltas(current: EmojiCount[], deltas: EmojiDeltas): EmojiCount[] {
  const counts = new Map(current.map((e) => [e.emoji, e.count]));
  for (const [emoji, delta] of Object.entries(deltas)) counts.set(emoji, (counts.get(emoji) ?? 0) + delta);
  return [...counts].filter(([, count]) => count > 0).map(([emoji, count]) => ({ emoji, count }));
}

/**
 * Change someone's leaderboard rows: `delta` to the count, and `emojis` to the
 * per-emoji breakdown (reaction trackers). A delta of 0 changes just the
 * breakdown, for an emoji added to or taken off an already counted reaction.
 */
export async function adjustTotals(
  ctx: MutationCtx,
  guildId: string,
  trackerId: Id<"trackers">,
  userId: string,
  buckets: Bucket[],
  delta: number,
  emojis: EmojiDeltas = {},
) {
  const hasEmojis = Object.keys(emojis).length > 0;
  for (const { period, bucket } of buckets) {
    const row = await ctx.db
      .query("trackerTotals")
      .withIndex("by_board_user", (q) =>
        q.eq("trackerId", trackerId).eq("period", period).eq("bucket", bucket).eq("userId", userId),
      )
      .unique();
    if (row) {
      const count = row.count + delta;
      if (count <= 0) {
        await ctx.db.delete(row._id);
        continue;
      }
      const patch: Partial<Doc<"trackerTotals">> = {};
      if (delta !== 0) patch.count = count;
      // Rows from before breakdowns stay without one until fillEmojiBreakdowns
      // runs, rather than show a breakdown of only the newest reactions.
      if (hasEmojis && row.emojis) patch.emojis = applyEmojiDeltas(row.emojis, emojis);
      if (Object.keys(patch).length > 0) await ctx.db.patch(row._id, patch);
    } else if (delta > 0) {
      await ctx.db.insert("trackerTotals", {
        guildId,
        trackerId,
        period,
        bucket,
        userId,
        count: delta,
        ...(hasEmojis ? { emojis: applyEmojiDeltas([], emojis) } : {}),
      });
    }
  }
}

/** The server's reaction trackers that count this emoji (any of their emoji). */
async function reactionTrackersFor(ctx: { db: QueryCtx["db"] }, guildId: string, emoji: string) {
  const key = normalizeEmoji(emoji);
  return (await trackersFor(ctx, guildId)).filter(
    (t) => trackerKind(t) === "reaction" && trackerEmojis(t).some((e) => e.emoji === key),
  );
}

/** Which of the tracker's emoji a reaction event stands for. Older events: just the first. */
export function eventEmojis(event: Doc<"trackerEvents">, tracker: Doc<"trackers">) {
  return event.emojis ?? [tracker.emoji];
}

/**
 * One of the reactor's emoji came off the message. The event stays (and keeps
 * counting) while they still have another of the tracker's emoji on it.
 * Returns true if the event was deleted and uncounted.
 */
async function dropEmoji(
  ctx: MutationCtx,
  tracker: Doc<"trackers">,
  event: Doc<"trackerEvents">,
  key: string,
) {
  const current = new Set(trackerEmojis(tracker).map((e) => e.emoji));
  const had = eventEmojis(event, tracker);
  const left = had.filter((e) => e !== key && current.has(e));
  if (left.length > 0) {
    await ctx.db.patch(event._id, { emojis: left });
    const gone = had.filter((e) => !left.includes(e));
    await adjustTotals(ctx, tracker.guildId, tracker._id, event.targetId, event.buckets, 0, eachEmoji(gone, -1));
    return false;
  }
  await adjustTotals(ctx, tracker.guildId, tracker._id, event.targetId, event.buckets, -1, eachEmoji(had, -1));
  await ctx.db.delete(event._id);
  return true;
}

/**
 * A reaction was added. Counts it toward every enabled tracker using that
 * emoji, if the reactor is allowed to. One person counts once per message,
 * whichever (and however many) of the tracker's emoji they use. Returns what
 * was counted.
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
    /** For emoji stats: a custom emoji's name, to show it. Older bots leave it out. */
    emojiInfo: v.optional(vEmojiInfo),
  },
  handler: async (ctx, args) => {
    const guild = await requireGuild(ctx, args.guildId);
    if (!guild.active) return { counted: [] };
    const key = normalizeEmoji(args.emoji);
    await countReaction(ctx, guild, key, args.emojiInfo);
    const trackers = await reactionTrackersFor(ctx, args.guildId, key);
    const isManager =
      args.reactor.isAdmin || args.reactor.roleIds.some((r) => guild.managerRoleIds.includes(r));

    const counted: string[] = [];
    for (const tracker of trackers) {
      if (!tracker.enabled) continue;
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
      if (duplicate) {
        // Already counted: remember this emoji too, so removing just one doesn't uncount.
        const emojis = eventEmojis(duplicate, tracker);
        if (!emojis.includes(key)) {
          await ctx.db.patch(duplicate._id, { emojis: [...emojis, key] });
          await adjustTotals(ctx, args.guildId, tracker._id, duplicate.targetId, duplicate.buckets, 0, {
            [key]: 1,
          });
        }
        continue;
      }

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
        emojis: [key],
        buckets,
      });
      await adjustTotals(ctx, args.guildId, tracker._id, args.targetId, buckets, 1, { [key]: 1 });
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

/**
 * A reaction was removed: undo exactly what it counted, once the reactor has
 * none of the tracker's emoji left on the message.
 */
export const removeReaction = botMutation({
  args: {
    guildId: v.string(),
    emoji: v.string(),
    messageId: v.string(),
    reactorId: v.string(),
  },
  handler: async (ctx, args) => {
    const key = normalizeEmoji(args.emoji);
    const trackers = await reactionTrackersFor(ctx, args.guildId, key);
    let removed = 0;
    for (const tracker of trackers) {
      const event = await ctx.db
        .query("trackerEvents")
        .withIndex("by_tracker_message_reactor", (q) =>
          q.eq("trackerId", tracker._id).eq("messageId", args.messageId).eq("reactorId", args.reactorId),
        )
        .unique();
      if (!event || !(await dropEmoji(ctx, tracker, event, key))) continue;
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
    const isReaction = trackerKind(tracker) === "reaction";
    for (const event of page.page) {
      const buckets = bucketsFor(event.at, guild.timezone, guild.weekStart);
      const emojis = isReaction ? eventEmojis(event, tracker) : [];
      await ctx.db.patch(event._id, { buckets, ...(isReaction ? { emojis } : {}) });
      await adjustTotals(ctx, tracker.guildId, trackerId, event.targetId, buckets, 1, eachEmoji(emojis, 1));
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

// ------------------------------------------------- emoji breakdowns

const FILL_PAGE = 100;

/**
 * One-time job: give every reaction tracker's leaderboard rows their per-emoji
 * breakdown, from the counted events. Leaves the counts alone, so boards keep
 * working while it runs. Run once after deploying breakdowns:
 * `npx convex run trackers:fillEmojiBreakdowns`. Safe to run again.
 */
export const fillEmojiBreakdowns = internalMutation({
  args: {},
  handler: async (ctx) => {
    let started = 0;
    for await (const tracker of ctx.db.query("trackers")) {
      if (trackerKind(tracker) !== "reaction") continue;
      await ctx.scheduler.runAfter(0, internal.trackers.fillTrackerBreakdown, {
        trackerId: tracker._id,
        phase: "clear",
      });
      started++;
    }
    return { started };
  },
});

/**
 * "clear" starts each row's breakdown from empty. "count" then adds every
 * event from before the clear finished; reactions after that are counted live
 * into the emptied rows, so nothing is counted twice.
 */
export const fillTrackerBreakdown = internalMutation({
  args: {
    trackerId: v.id("trackers"),
    phase: v.union(v.literal("clear"), v.literal("count")),
    cursor: v.optional(v.union(v.string(), v.null())),
    /** Count events before this time. Set when the clear phase ends. */
    before: v.optional(v.number()),
  },
  handler: async (ctx, { trackerId, phase, cursor, before }) => {
    const tracker = await ctx.db.get(trackerId);
    if (!tracker) return;
    if (phase === "clear") {
      const page = await ctx.db
        .query("trackerTotals")
        .withIndex("by_tracker", (q) => q.eq("trackerId", trackerId))
        .paginate({ cursor: cursor ?? null, numItems: PAGE });
      for (const row of page.page) await ctx.db.patch(row._id, { emojis: [] });
      await ctx.scheduler.runAfter(0, internal.trackers.fillTrackerBreakdown, {
        trackerId,
        phase: page.isDone ? "count" : "clear",
        cursor: page.isDone ? null : page.continueCursor,
        ...(page.isDone ? { before: Date.now() } : {}),
      });
      return;
    }
    const cutoff = before ?? Date.now();
    const page = await ctx.db
      .query("trackerEvents")
      .withIndex("by_tracker", (q) => q.eq("trackerId", trackerId).lt("at", cutoff))
      .paginate({ cursor: cursor ?? null, numItems: FILL_PAGE });
    // Add up each row's change first, then write each row once.
    const rows = new Map<string, { userId: string; bucket: Bucket; emojis: EmojiDeltas }>();
    for (const event of page.page) {
      const emojis = eventEmojis(event, tracker);
      // Pin down which emoji older events stand for, in case the first emoji changes.
      if (!event.emojis) await ctx.db.patch(event._id, { emojis });
      for (const bucket of event.buckets) {
        const key = `${event.targetId}|${bucket.period}|${bucket.bucket}`;
        const row = rows.get(key) ?? { userId: event.targetId, bucket, emojis: {} };
        for (const emoji of emojis) row.emojis[emoji] = (row.emojis[emoji] ?? 0) + 1;
        rows.set(key, row);
      }
    }
    for (const { userId, bucket, emojis } of rows.values()) {
      await adjustTotals(ctx, tracker.guildId, trackerId, userId, [bucket], 0, emojis);
    }
    if (!page.isDone) {
      await ctx.scheduler.runAfter(0, internal.trackers.fillTrackerBreakdown, {
        trackerId,
        phase: "count",
        cursor: page.continueCursor,
        before: cutoff,
      });
    }
  },
});
