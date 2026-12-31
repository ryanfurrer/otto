/**
 * Trackers: counters with leaderboards. Reaction trackers count reactions a
 * message gets, for its author (kudos, bans); phrase trackers count messages
 * containing some text; emoji use trackers count messages using an emoji, for
 * whoever uses it (who sends 💀 the most); soundboard trackers count
 * soundboard sounds played in voice channels, for whoever plays them.
 */
import { v } from "convex/values";
import { internal } from "./_generated/api";
import type { Doc, Id } from "./_generated/dataModel";
import { internalMutation, type MutationCtx, type QueryCtx } from "./_generated/server";
import { vAnnounce, vChannelMode, vSound, vTrackerAccess, vTrackerKind, vVoiceSeat } from "./schema";
import { checkAnnounceTemplate } from "./lib/announce";
import { countsInChannel, MAX_FILTER_CHANNELS, type ChannelMode } from "./lib/channels";
import { audit } from "./lib/audit";
import { matchupsFor } from "./lib/matchups";
import { noteLimitReached } from "./lib/noticeCenter";
import { adjustRows, applyEmojiDeltas, boardEmojiTotals, eachEmoji, type EmojiDeltas, type SoundDeltas } from "./lib/boards";
import { addSoundPlay } from "./lib/soundBoards";
import { adjustReactorTotals, topReactorsCatchingUp, liveReactorRun, startTopReactors, stopTopReactors } from "./lib/topReactors";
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
import { checkPattern } from "./lib/pattern";
import { bucketsFor, vBucket, vPeriod, type Bucket, type Period } from "./lib/periods";
import { PHRASE_MAX, PHRASE_MIN } from "./lib/phrase";
import {
  cleanTestMessage,
  DESCRIPTION_MAX,
  MAX_EMOJIS,
  MAX_PHRASES,
  MAX_SOUNDS,
  MAX_TEST_MESSAGES,
  TEST_MESSAGE_MAX,
  type TestMessage,
} from "./lib/trackerLists";

export const MAX_TRACKERS = 25;

export type TrackerKind = typeof vTrackerKind.type;

export function trackerKind(t: Doc<"trackers">): TrackerKind {
  return t.kind ?? "reaction";
}

/** Kinds that count a list of emoji, with a per-emoji breakdown on their leaderboards. */
export function countsEmoji(kind: TrackerKind) {
  return kind === "reaction" || kind === "emojiUse";
}

/** The emoji a tracker counts (reaction and emoji use trackers) or shows (phrase trackers), first one first. */
export function trackerEmojis(t: Doc<"trackers">): ParsedEmoji[] {
  const first: ParsedEmoji = { emoji: t.emoji, emojiDisplay: t.emojiDisplay };
  if (t.emojiImageUrl) first.emojiImageUrl = t.emojiImageUrl;
  return countsEmoji(trackerKind(t)) ? [first, ...(t.extraEmojis ?? [])] : [first];
}

/**
 * Whether a tracker keeps board-wide emoji totals (trackerEmojiTotals): reaction
 * and emoji use trackers with more than one emoji, the ones whose leaderboards
 * show a per-emoji breakdown. With one emoji, its total is the board's total,
 * so there's nothing to keep.
 */
export function keepsBoardTotals(t: Doc<"trackers">) {
  return countsEmoji(trackerKind(t)) && trackerEmojis(t).length > 1;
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

export type VoiceSeat = typeof vVoiceSeat.type;

/** Where Otto sits for a soundboard tracker. Trackers from before seats follow the busiest channel. */
export function voiceSeatOf(t: Doc<"trackers">): VoiceSeat | null {
  return trackerKind(t) === "soundboard" ? (t.voiceSeat ?? "busiest") : null;
}

/** Check a voice seat: a channel id, or "busiest". Channel types aren't known here, like other channel fields. */
function checkVoiceSeat(seat: VoiceSeat): VoiceSeat {
  if (seat === "busiest") return seat;
  if (!/^\d{17,20}$/.test(seat.channelId)) fail("INVALID", "That isn't a voice channel.");
  return { channelId: seat.channelId };
}

const seatText = (seat: VoiceSeat) => (seat === "busiest" ? "busiest channel" : `<#${seat.channelId}>`);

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
    /** Emoji use trackers: reactions they add with the emoji count too. */
    countReactions: t.countReactions ?? false,
    /** Soundboard trackers: the sounds that count. Empty = every sound. */
    sounds: t.sounds ?? [],
    /** Soundboard trackers: where Otto sits in voice. Null for other kinds. */
    voiceSeat: voiceSeatOf(t),
    emoji: t.emoji,
    emojiDisplay: t.emojiDisplay,
    emojiImageUrl: t.emojiImageUrl,
    access: t.access,
    roleIds: t.roleIds,
    allowSelf: t.allowSelf,
    pileOns: t.pileOns ?? false,
    channelMode: t.channelMode ?? "all",
    channelIds: t.channelIds ?? [],
    announce: t.announce ?? null,
    announceError: t.announceError,
    /** Reaction trackers: the leaderboard also ranks top reactors. */
    showTopReactors: t.showTopReactors ?? false,
    /** Still counting reactions from before "Show top reactors" was turned on. */
    topReactorsCatchingUp: topReactorsCatchingUp(t),
    enabled: t.enabled,
  };
}

/** Check announcement settings from a form or command. */
function checkAnnounce(announce: {
  channelId: string
  template: string
  rescindTemplate?: string
  pileOnTemplate?: string
  pileOnRescindTemplate?: string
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
  let pileOnTemplate: string | undefined;
  if (announce.pileOnTemplate !== undefined) {
    const checked = checkAnnounceTemplate(announce.pileOnTemplate);
    if (!checked.ok) fail("INVALID", checked.error.replace("announcement message", "pile-on message"));
    pileOnTemplate = checked.template;
  }
  let pileOnRescindTemplate: string | undefined;
  if (announce.pileOnRescindTemplate !== undefined) {
    const checked = checkAnnounceTemplate(announce.pileOnRescindTemplate);
    if (!checked.ok) fail("INVALID", checked.error.replace("announcement message", "pile-on take-back message"));
    pileOnRescindTemplate = checked.template;
  }
  return {
    channelId: announce.channelId,
    template: template.template,
    ...(rescindTemplate !== undefined ? { rescindTemplate } : {}),
    ...(pileOnTemplate !== undefined ? { pileOnTemplate } : {}),
    ...(pileOnRescindTemplate !== undefined ? { pileOnRescindTemplate } : {}),
    ping: announce.ping,
    ...(announce.quote ? { quote: true } : {}),
  };
}

/** Check a channel filter from a form or command. `what` is the thing it belongs to, for the error. */
export function checkChannels(mode: ChannelMode, ids: string[] | undefined, what = "A tracker") {
  const channelIds = [...new Set(ids ?? [])];
  if (channelIds.some((id) => !/^\d{17,20}$/.test(id))) fail("INVALID", "That isn't a channel.");
  if (channelIds.length > MAX_FILTER_CHANNELS) {
    fail("LIMIT", `${what} can list up to ${MAX_FILTER_CHANNELS} channels.`);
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
 * "new" is the dashboard's page for making one (/trackers/new).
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
  "setup",
  "remind",
  "feedback",
  "new",
]);

/** The keys a server's trackers and matchups use, leaving out the one being renamed. */
export async function takenKeys(ctx: { db: QueryCtx["db"] }, guildId: string, selfId?: Id<"trackers"> | Id<"matchups">) {
  const all = [...(await trackersFor(ctx, guildId)), ...(await matchupsFor(ctx, guildId))];
  return new Set(all.filter((x) => x._id !== selfId).map((x) => x.key));
}

/** A unique, command-safe key for a tracker's or matchup's name. */
export function keyFor(name: string, taken: Set<string>, fallback: "tracker" | "matchup" = "tracker") {
  const base = slugify(name) || fallback;
  let key = base;
  for (let i = 2; RESERVED_KEYS.has(key) || taken.has(key); i++) key = `${base.slice(0, 29)}-${i}`;
  return key;
}

export function checkName(input: string) {
  const name = input.trim();
  if (name.length < 1 || name.length > 32) fail("INVALID", "Names must be 1-32 characters.");
  return name;
}

function slugify(name: string) {
  return name
    .toLowerCase()
    .normalize("NFKD")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 32);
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

/**
 * How much a tracker has counted, for its dashboard page. `emojis` is each
 * emoji's all-time uses across everyone, from the same kept totals as the
 * leaderboards. Null unless the tracker counts more than one emoji (with one,
 * it would just repeat `total`), and while older rows have no breakdown.
 */
export const summary = managerQuery({
  args: { trackerId: v.id("trackers") },
  handler: async (ctx, { guildId, trackerId }) => {
    const tracker = await requireTracker(ctx, guildId, trackerId);
    const rows = await ctx.db
      .query("trackerTotals")
      .withIndex("by_board", (q) => q.eq("trackerId", trackerId).eq("period", "all").eq("bucket", "all"))
      .collect();
    const counted = rows.filter((r) => r.count > 0);
    return {
      total: counted.reduce((sum, r) => sum + r.count, 0),
      people: counted.length,
      emojis: keepsBoardTotals(tracker) ? await boardEmojiTotals(ctx, trackerId, "all", "all") : null,
    };
  },
});

/**
 * For the bot: every active server's enabled trackers. They become per-server
 * slash commands, and phrase and emoji use trackers tell the bot what to look
 * for in messages. The bot subscribes to this, so dashboard edits apply right away.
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
            showTopReactors: trackerKind(t) === "reaction" && t.showTopReactors === true,
            /** Emoji use trackers: the emoji to look for in messages (match keys). */
            emojis: trackerKind(t) === "emojiUse" ? trackerEmojis(t).map((e) => e.emoji) : [],
            /** Where it counts, so the bot knows which voice channels soundboard trackers listen in. */
            channelMode: t.channelMode ?? "all",
            channelIds: t.channelIds ?? [],
            /** Soundboard trackers: the voice channel Otto sits in, or "busiest". */
            voiceSeat: voiceSeatOf(t),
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

export function checkEmoji(input: string) {
  const parsed = parseEmoji(input);
  if (!parsed) {
    fail("INVALID", "That doesn't look like an emoji. Use a standard emoji or one of this server's custom emoji.");
  }
  // Using an animated emoji needs Discord Nitro, so most members couldn't use it.
  if (parsed.emojiDisplay.startsWith("<a:")) {
    fail("INVALID", "Animated emoji need Discord Nitro to use, so pick a still one that everyone can use.");
  }
  return parsed;
}

/**
 * Check a reaction or emoji use tracker's emoji list. Two trackers of the same
 * kind can't share an emoji: a reaction has to mean one thing, and two boards
 * for the same emoji would only ever match. A reaction tracker and an emoji
 * use tracker can share one: one ranks who gets it, the other who uses it.
 */
function checkEmojis(
  existing: Doc<"trackers">[],
  inputs: string[],
  kind: TrackerKind,
  selfId?: Id<"trackers">,
) {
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
        trackerKind(t) === kind &&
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

/** Check a soundboard tracker's sound list. Empty means every sound. */
function checkSounds(inputs: (typeof vSound.type)[]) {
  const sounds: (typeof vSound.type)[] = [];
  for (const sound of inputs) {
    // Server sounds have snowflake ids; Discord's own sounds have small numbers.
    if (!/^\d{1,25}$/.test(sound.id)) fail("INVALID", "That isn't a soundboard sound.");
    const name = sound.name.trim().slice(0, 32) || "Sound";
    if (!sounds.some((s) => s.id === sound.id)) {
      sounds.push({ id: sound.id, name, ...(sound.emoji ? { emoji: sound.emoji.slice(0, 64) } : {}) });
    }
  }
  if (sounds.length > MAX_SOUNDS) fail("LIMIT", `A tracker can count up to ${MAX_SOUNDS} sounds.`);
  return sounds;
}

const soundList = (sounds: (typeof vSound.type)[]) =>
  sounds.length === 0 ? "every sound" : sounds.map((s) => s.name).join(", ");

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
export function checkDescription(input: string) {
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
    /** Reaction and emoji use trackers: the emoji to count. Phrase trackers: the emoji shown with the name. */
    emoji: v.optional(v.string()),
    /** Reaction and emoji use trackers: every emoji to count, first one shown with the name. Replaces `emoji`. */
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
    /** Emoji use trackers: reactions they add with the emoji count too. */
    countReactions: v.optional(v.boolean()),
    /** Soundboard trackers: the sounds that count. Empty or missing = every sound. */
    sounds: v.optional(v.array(vSound)),
    /** Soundboard trackers: where Otto sits in voice. Required for them. */
    voiceSeat: v.optional(vVoiceSeat),
    access: v.optional(vTrackerAccess),
    roleIds: v.optional(v.array(v.string())),
    allowSelf: v.optional(v.boolean()),
    channelMode: v.optional(vChannelMode),
    channelIds: v.optional(v.array(v.string())),
  },
  handler: async (ctx, { guildId, ...args }) => {
    const name = checkName(args.name);
    const existing = await trackersFor(ctx, guildId);
    if (existing.length >= MAX_TRACKERS) fail("LIMIT", `A server can have up to ${MAX_TRACKERS} trackers.`);
    await noteLimitReached(ctx, guildId, "trackers", MAX_TRACKERS, existing.length + 1);
    const kind = args.kind ?? "reaction";
    const emojis = countsEmoji(kind)
      ? checkEmojis(existing, args.emojis ?? (args.emoji !== undefined ? [args.emoji] : []), kind)
      : [checkEmoji(args.emoji ?? (kind === "soundboard" ? "🔊" : "💬"))];
    const sounds = kind === "soundboard" ? checkSounds(args.sounds ?? []) : [];
    if (kind === "soundboard" && args.voiceSeat === undefined) {
      fail("INVALID", "Pick a voice channel for Otto to sit in, or have it follow the busiest one.");
    }
    const voiceSeat = kind === "soundboard" ? checkVoiceSeat(args.voiceSeat!) : undefined;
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
      key: keyFor(name, await takenKeys(ctx, guildId)),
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
      ...(kind === "emojiUse" ? { countReactions: args.countReactions ?? true } : {}),
      ...(kind === "soundboard" && sounds.length > 0 ? { sounds } : {}),
      ...(voiceSeat ? { voiceSeat } : {}),
      ...emojiFields(emojis),
      // Phrase and emoji use trackers count whoever says or uses it.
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
        : kind === "soundboard"
          ? `${emojis[0].emojiDisplay} ${name} (soundboard: ${soundList(sounds)}, sits in ${seatText(voiceSeat!)})`
          : `${displayed(emojis)} ${name}`,
    );
    return publicTracker((await ctx.db.get(id))!);
  },
});

export async function requireTracker(ctx: QueryCtx, guildId: string, trackerId: Id<"trackers">) {
  const tracker = await ctx.db.get(trackerId);
  if (!tracker || tracker.guildId !== guildId) fail("NOT_FOUND", "That tracker doesn't exist anymore.");
  return tracker;
}

export const update = managerMutation({
  args: {
    trackerId: v.id("trackers"),
    name: v.optional(v.string()),
    /** An empty string removes it. */
    description: v.optional(v.string()),
    /** Reaction and emoji use trackers: the new first emoji (the others stay). Phrase trackers: the emoji shown. */
    emoji: v.optional(v.string()),
    /** Reaction and emoji use trackers: every emoji to count, first one shown with the name. */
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
    /** Emoji use trackers: reactions they add with the emoji count too. */
    countReactions: v.optional(v.boolean()),
    /** Soundboard trackers: the sounds that count. Empty = every sound. */
    sounds: v.optional(v.array(vSound)),
    /** Soundboard trackers: where Otto sits in voice. */
    voiceSeat: v.optional(vVoiceSeat),
    access: v.optional(vTrackerAccess),
    roleIds: v.optional(v.array(v.string())),
    allowSelf: v.optional(v.boolean()),
    /** Reaction trackers: count pile-ons against whoever piles on. */
    pileOns: v.optional(v.boolean()),
    channelMode: v.optional(vChannelMode),
    channelIds: v.optional(v.array(v.string())),
    /** Reaction and emoji use trackers: announce each one counted. `null` turns it off. */
    announce: v.optional(v.union(v.null(), vAnnounce)),
    /** Reaction trackers: also rank top reactors. */
    showTopReactors: v.optional(v.boolean()),
    enabled: v.optional(v.boolean()),
  },
  handler: async (ctx, { guildId, trackerId, ...changes }) => {
    const tracker = await requireTracker(ctx, guildId, trackerId);
    const patch: Partial<Doc<"trackers">> = {};
    const notes: string[] = [];

    if (changes.name !== undefined && changes.name.trim() !== tracker.name) {
      const name = checkName(changes.name);
      patch.name = name;
      // The key (and so the /command) follows the name.
      const key = keyFor(name, await takenKeys(ctx, guildId, trackerId));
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
    const kind = trackerKind(tracker);
    if (countsEmoji(kind)) {
      const current = trackerEmojis(tracker);
      const inputs =
        changes.emojis ??
        (changes.emoji !== undefined
          ? [changes.emoji, ...current.slice(1).map((e) => e.emojiDisplay)]
          : undefined);
      if (inputs !== undefined) {
        const emojis = checkEmojis(await trackersFor(ctx, guildId), inputs, kind, trackerId);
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
    if (kind === "phrase") {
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
      delete changes.announce;
    }
    if (kind === "emojiUse" && changes.countReactions !== undefined) {
      if (changes.countReactions !== (tracker.countReactions ?? false)) {
        patch.countReactions = changes.countReactions;
        notes.push(changes.countReactions ? "reactions count too" : "only messages count");
      }
    }
    if (kind === "soundboard") {
      if (changes.sounds !== undefined) {
        const sounds = checkSounds(changes.sounds);
        if (soundList(sounds) !== soundList(tracker.sounds ?? [])) {
          patch.sounds = sounds.length > 0 ? sounds : undefined;
          notes.push(`sounds → ${soundList(sounds)}`);
        }
      }
      if (changes.voiceSeat !== undefined) {
        const seat = checkVoiceSeat(changes.voiceSeat);
        if (seatText(seat) !== seatText(voiceSeatOf(tracker)!)) {
          patch.voiceSeat = seat;
          notes.push(`sits in → ${seatText(seat)}`);
        }
      }
      // Soundboard plays aren't messages, so there's nothing to quote or link to.
      delete changes.announce;
    }
    if (kind !== "reaction") {
      // Access rules are about who reacts to whom, so they're for reaction trackers only.
      delete changes.access;
      delete changes.roleIds;
      delete changes.allowSelf;
      delete changes.pileOns;
      delete changes.showTopReactors;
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
    if (changes.pileOns !== undefined && changes.pileOns !== (tracker.pileOns ?? false)) {
      patch.pileOns = changes.pileOns;
      notes.push(`pile-ons → ${changes.pileOns ? "count against the reactor" : "count for the author"}`);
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
    const topReactors = changes.showTopReactors !== undefined && changes.showTopReactors !== (tracker.showTopReactors ?? false);
    if (topReactors) notes.push(changes.showTopReactors ? "shows top reactors" : "stopped showing top reactors");
    if (notes.length === 0) return publicTracker(tracker);

    await ctx.db.patch(trackerId, patch);
    if (topReactors) {
      // Turning it on counts every past reaction in the background.
      if (changes.showTopReactors) await startTopReactors(ctx, tracker);
      else await stopTopReactors(ctx, tracker);
    }
    const updated = (await ctx.db.get(trackerId))!;
    // Going from one emoji to several or back: drop the board totals. With
    // several, each board starts again the next time something is counted on it.
    if (keepsBoardTotals(updated) !== keepsBoardTotals(tracker)) {
      await ctx.scheduler.runAfter(0, internal.trackers.resetBoardTotals, { trackerId });
    }
    await audit(ctx, guildId, ctx.actor, "tracker.update", `${tracker.name}: ${notes.join(", ")}`);
    return publicTracker(updated);
  },
});

export const remove = managerMutation({
  args: { trackerId: v.id("trackers") },
  handler: async (ctx, { guildId, trackerId }) => {
    const tracker = await requireTracker(ctx, guildId, trackerId);
    for (const matchup of await matchupsFor(ctx, guildId)) {
      if (matchup.firstTrackerId !== trackerId && matchup.secondTrackerId !== trackerId) continue;
      await ctx.db.delete(matchup._id);
      await audit(ctx, guildId, ctx.actor, "matchup.delete", `${matchup.emojiDisplay} ${matchup.name}`);
    }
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

export { applyEmojiDeltas, eachEmoji, type EmojiDeltas, type SoundDeltas } from "./lib/boards";

/**
 * Changes to one tracker's board-wide emoji totals (trackerEmojiTotals),
 * gathered while people's rows change and written once per board by
 * `flushBoardChanges`. Jobs that change many rows share one, so each board is
 * written once per run instead of once per person. Trackers that don't keep
 * totals (see `keepsBoardTotals`) gather nothing.
 */
export type BoardChanges = {
  guildId: string;
  trackerId: Id<"trackers">;
  keep: boolean;
  boards: Map<string, { period: Period; bucket: string; emojis: EmojiDeltas }>;
};

export function boardChanges(tracker: Doc<"trackers">): BoardChanges {
  return { guildId: tracker.guildId, trackerId: tracker._id, keep: keepsBoardTotals(tracker), boards: new Map() };
}

function noteBoardChange(changes: BoardChanges, { period, bucket }: Bucket, diff: EmojiDeltas) {
  if (!changes.keep || Object.keys(diff).length === 0) return;
  const key = `${period}|${bucket}`;
  const board = changes.boards.get(key) ?? { period, bucket, emojis: {} };
  for (const [emoji, n] of Object.entries(diff)) board.emojis[emoji] = (board.emojis[emoji] ?? 0) + n;
  changes.boards.set(key, board);
}

async function boardTotalsRow(
  ctx: { db: QueryCtx["db"] },
  trackerId: Id<"trackers">,
  period: Period,
  bucket: string,
) {
  return await ctx.db
    .query("trackerEmojiTotals")
    .withIndex("by_board", (q) => q.eq("trackerId", trackerId).eq("period", period).eq("bucket", bucket))
    .unique();
}

/**
 * Set a board's emoji totals to the sum of its people's breakdowns. `rows`
 * must be every row on the board, read in this same mutation.
 */
async function writeBoardTotals(
  ctx: MutationCtx,
  guildId: string,
  trackerId: Id<"trackers">,
  period: Period,
  bucket: string,
  rows: Doc<"trackerTotals">[],
) {
  const counted = rows.filter((r) => r.count > 0);
  const complete = counted.every((r) => r.emojis !== undefined);
  const sums = new Map<string, number>();
  for (const row of counted) {
    for (const { emoji, count } of row.emojis ?? []) sums.set(emoji, (sums.get(emoji) ?? 0) + count);
  }
  const emojis = [...sums].filter(([, n]) => n > 0).map(([emoji, count]) => ({ emoji, count }));
  const existing = await boardTotalsRow(ctx, trackerId, period, bucket);
  if (existing) await ctx.db.patch(existing._id, { emojis, complete });
  else await ctx.db.insert("trackerEmojiTotals", { guildId, trackerId, period, bucket, emojis, complete });
  return { complete };
}

/** Boards with up to this many people are added up on the spot when they have no totals row yet. */
const SMALL_BOARD = 50;

/**
 * Write gathered changes. A board with a totals row gets the change. One
 * without (a new period, or a board from before totals rows) is added up
 * from its rows instead: on the spot when small, otherwise in its own
 * mutation so a busy reaction doesn't read a big board.
 */
export async function flushBoardChanges(ctx: MutationCtx, changes: BoardChanges) {
  const { guildId, trackerId, keep } = changes;
  if (!keep) return;
  for (const { period, bucket, emojis } of changes.boards.values()) {
    if (Object.values(emojis).every((n) => n === 0)) continue;
    const board = await boardTotalsRow(ctx, trackerId, period, bucket);
    if (board) {
      await ctx.db.patch(board._id, { emojis: applyEmojiDeltas(board.emojis, emojis) });
      continue;
    }
    const rows = await ctx.db
      .query("trackerTotals")
      .withIndex("by_board", (q) => q.eq("trackerId", trackerId).eq("period", period).eq("bucket", bucket))
      .take(SMALL_BOARD + 1);
    if (rows.length <= SMALL_BOARD) await writeBoardTotals(ctx, guildId, trackerId, period, bucket, rows);
    else await ctx.scheduler.runAfter(0, internal.trackers.startBoardTotals, { trackerId, period, bucket });
  }
  changes.boards.clear();
}

/**
 * Change someone's leaderboard rows (who got them). See `adjustRows`.
 * Board-wide emoji totals change by the same amount as the breakdowns (when
 * the tracker keeps them); pass `boards` to gather those and write them later
 * with `flushBoardChanges`.
 */
export async function adjustTotals(
  ctx: MutationCtx,
  tracker: Doc<"trackers">,
  userId: string,
  buckets: Bucket[],
  delta: number,
  emojis: EmojiDeltas = {},
  boards?: BoardChanges,
  sounds: SoundDeltas = {},
) {
  const changes = boards ?? boardChanges(tracker);
  const changed = await adjustRows(ctx, "trackerTotals", tracker.guildId, tracker._id, userId, buckets, delta, emojis, sounds);
  for (const { bucket, emojis: diff } of changed) noteBoardChange(changes, bucket, diff);
  if (!boards) await flushBoardChanges(ctx, changes);
}

/**
 * The server's trackers a reaction with this emoji (any of their emoji) can
 * count toward: reaction trackers, and emoji use trackers (which only count
 * reactions when `countReactions` is on).
 */
async function trackersForReaction(ctx: { db: QueryCtx["db"] }, guildId: string, key: string) {
  const using = (await trackersFor(ctx, guildId)).filter(
    (t) => countsEmoji(trackerKind(t)) && trackerEmojis(t).some((e) => e.emoji === key),
  );
  return {
    reaction: using.filter((t) => trackerKind(t) === "reaction"),
    emojiUse: using.filter((t) => trackerKind(t) === "emojiUse"),
  };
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
    await adjustTotals(ctx, tracker, event.targetId, event.buckets, 0, eachEmoji(gone, -1));
    await adjustReactorTotals(ctx, tracker, event, 0, eachEmoji(gone, -1));
    return false;
  }
  await adjustTotals(ctx, tracker, event.targetId, event.buckets, -1, eachEmoji(had, -1));
  await adjustReactorTotals(ctx, tracker, event, -1, eachEmoji(had, -1));
  await ctx.db.delete(event._id);
  return true;
}

/**
 * A reaction was added. Counts it toward every enabled tracker using that
 * emoji, if the reactor is allowed to. One person counts once per message,
 * whichever (and however many) of the tracker's emoji they use. With
 * `pileOns`, only the first counted reaction counts for the author; later
 * ones count against their reactor. Returns what was counted.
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
    const { reaction: trackers, emojiUse } = await trackersForReaction(ctx, args.guildId, key);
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
          await adjustTotals(ctx, tracker, duplicate.targetId, duplicate.buckets, 0, {
            [key]: 1,
          });
          await adjustReactorTotals(ctx, tracker, duplicate, 0, { [key]: 1 });
        }
        continue;
      }

      // A pile-on: the message already counted for someone else's reaction,
      // so this one counts against whoever added it. One indexed read, and
      // only on trackers that use it.
      const pileOn =
        tracker.pileOns === true &&
        (await ctx.db
          .query("trackerEvents")
          .withIndex("by_tracker_message_reactor", (q) =>
            q.eq("trackerId", tracker._id).eq("messageId", args.messageId),
          )
          .first()) !== null;
      const targetId = pileOn ? args.reactor.userId : args.targetId;

      const at = Date.now();
      const buckets = bucketsFor(at, guild.timezone, guild.weekStart);
      const reactorRun = liveReactorRun(tracker) ?? undefined;
      await ctx.db.insert("trackerEvents", {
        guildId: args.guildId,
        trackerId: tracker._id,
        messageId: args.messageId,
        channelId: args.channelId,
        reactorId: args.reactor.userId,
        targetId,
        at,
        emojis: [key],
        buckets,
        ...(pileOn ? { pileOn: true as const } : {}),
        reactorRun,
      });
      await adjustTotals(ctx, tracker, targetId, buckets, 1, { [key]: 1 });
      // A pile-on reactor still gave the reaction, so it counts toward their Top reactors total too.
      await adjustReactorTotals(ctx, tracker, { reactorId: args.reactor.userId, buckets, reactorRun }, 1, { [key]: 1 });
      counted.push(pileOn ? `${tracker.name} (pile-on)` : tracker.name);
      if (tracker.announce) {
        await ctx.scheduler.runAfter(0, internal.announcements.send, {
          trackerId: tracker._id,
          guildId: args.guildId,
          channelId: args.channelId,
          messageId: args.messageId,
          reactorId: args.reactor.userId,
          targetId,
          kind: pileOn ? "pileOn" : "count",
        });
      }
    }
    // Emoji use trackers that count reactions: a point for the reactor, once
    // per message. Reacting to your own message doesn't count: its text does.
    for (const tracker of emojiUse) {
      if (!tracker.enabled || !tracker.countReactions) continue;
      if (args.reactor.userId === args.targetId) continue;
      if (!countsInChannel(tracker, args.channelPath ?? [args.channelId])) continue;
      const duplicate = await ctx.db
        .query("trackerEvents")
        .withIndex("by_tracker_message_reactor", (q) =>
          q.eq("trackerId", tracker._id).eq("messageId", args.messageId).eq("reactorId", args.reactor.userId),
        )
        .unique();
      if (duplicate) {
        const emojis = eventEmojis(duplicate, tracker);
        if (!emojis.includes(key)) {
          await ctx.db.patch(duplicate._id, { emojis: [...emojis, key] });
          await adjustTotals(ctx, tracker, duplicate.targetId, duplicate.buckets, 0, { [key]: 1 });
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
        targetId: args.reactor.userId,
        at,
        emojis: [key],
        buckets,
        reacted: true,
      });
      await adjustTotals(ctx, tracker, args.reactor.userId, buckets, 1, { [key]: 1 });
      counted.push(tracker.name);
      if (tracker.announce) {
        await ctx.scheduler.runAfter(0, internal.announcements.send, {
          trackerId: tracker._id,
          guildId: args.guildId,
          channelId: args.channelId,
          messageId: args.messageId,
          reactorId: args.reactor.userId,
          targetId: args.reactor.userId,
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
    const { reaction: trackers, emojiUse } = await trackersForReaction(ctx, args.guildId, key);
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
          kind: event.pileOn ? "pileOnRescind" : "rescind",
        });
      }
    }
    // Emoji use trackers: take back a point a reaction gave. Points from the
    // message's own text stay. Taking one back doesn't announce anything.
    for (const tracker of emojiUse) {
      const event = await ctx.db
        .query("trackerEvents")
        .withIndex("by_tracker_message_reactor", (q) =>
          q.eq("trackerId", tracker._id).eq("messageId", args.messageId).eq("reactorId", args.reactorId),
        )
        .unique();
      if (!event?.reacted) continue;
      if (await dropEmoji(ctx, tracker, event, key)) removed++;
    }
    return { removed };
  },
});

// ------------------------------------------------------- message text

/** Add up a list of emoji into deltas: +1 for `added`, -1 for `gone`. */
function emojiChanges(added: string[], gone: string[]): EmojiDeltas {
  return { ...eachEmoji(added, 1), ...eachEmoji(gone, -1) };
}

/**
 * The bot saw a message that was posted, edited or deleted in a server with
 * phrase or emoji use trackers. The bot does the matching, so message text
 * never leaves the bot: `trackerIds` are the phrase trackers the text matches
 * now, and `emojis` the emoji use trackers' emoji it uses. Counts new matches
 * and uncounts trackers the message no longer matches. Each tracker counts a
 * message once, however many times it says the phrase or uses the emoji.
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
    /**
     * Emoji the text uses (match keys), out of the server's emoji use
     * trackers' emoji. Missing = a bot from before emoji use trackers: leave
     * those trackers alone.
     */
    emojis: v.optional(v.array(v.string())),
    /** Who wrote it. Only needed when something matches. */
    author: v.optional(vProfile),
  },
  handler: async (ctx, args) => {
    const guild = await requireGuild(ctx, args.guildId);
    if (!guild.active) return { counted: [], removed: 0 };
    const textTrackers = (await trackersFor(ctx, args.guildId)).filter(
      (t) => trackerKind(t) === "phrase" || (trackerKind(t) === "emojiUse" && args.emojis !== undefined),
    );
    const counted: string[] = [];
    let removed = 0;
    for (const tracker of textTrackers) {
      const isUse = trackerKind(tracker) === "emojiUse";
      // An emoji use tracker can also hold events for other people's reactions
      // to this message; those aren't about its text. The text's event is the
      // author's (nobody's reaction to their own message counts).
      const author = args.author?.userId;
      const existing = (
        await ctx.db
          .query("trackerEvents")
          .withIndex("by_tracker_message_reactor", (q) =>
            author
              ? q.eq("trackerId", tracker._id).eq("messageId", args.messageId).eq("reactorId", author)
              : q.eq("trackerId", tracker._id).eq("messageId", args.messageId),
          )
          .take(isUse && !author ? 500 : 1)
      ).find((e) => !e.reacted);
      const used = isUse
        ? trackerEmojis(tracker)
            .map((e) => e.emoji)
            .filter((key) => args.emojis!.includes(key))
        : [];
      const saysIt = isUse ? used.length > 0 : args.trackerIds.includes(tracker._id);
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
          ...(isUse ? { emojis: used } : {}),
          buckets,
        });
        await adjustTotals(ctx, tracker, args.author.userId, buckets, 1, eachEmoji(used, 1));
        counted.push(tracker.name);
        if (isUse && tracker.announce) {
          await ctx.scheduler.runAfter(0, internal.announcements.send, {
            trackerId: tracker._id,
            guildId: args.guildId,
            channelId: args.channelId,
            messageId: args.messageId,
            reactorId: args.author.userId,
            targetId: args.author.userId,
          });
        }
      } else if (!saysIt && existing && tracker.enabled) {
        // Edited so it no longer matches, or deleted. (Disabled trackers keep their counts.)
        const had = isUse ? eventEmojis(existing, tracker) : [];
        await adjustTotals(ctx, tracker, existing.targetId, existing.buckets, -1, eachEmoji(had, -1));
        await ctx.db.delete(existing._id);
        removed++;
      } else if (isUse && saysIt && existing && tracker.enabled) {
        // Still counted, but edited to use different ones of its emoji: keep the breakdown right.
        const had = eventEmojis(existing, tracker);
        const added = used.filter((e) => !had.includes(e));
        const gone = had.filter((e) => !used.includes(e));
        if (added.length > 0 || gone.length > 0) {
          await ctx.db.patch(existing._id, { emojis: used });
          await adjustTotals(ctx, tracker, existing.targetId, existing.buckets, 0, emojiChanges(added, gone));
        }
      }
    }
    if (counted.length > 0 && args.author) await upsertProfile(ctx, args.author);
    return { counted, removed };
  },
});

// ---------------------------------------------------------- soundboard

/** Where sounds from other servers add up in per-sound breakdowns. */
export const OTHER_SOUNDS = "other";

/** The breakdown entry a soundboard event adds to: its sound, or OTHER_SOUNDS. */
export function soundKey(event: Pick<Doc<"trackerEvents">, "soundId" | "otherSound">) {
  return event.otherSound || !event.soundId ? OTHER_SOUNDS : event.soundId;
}

/** Remember a sound's name and emoji for leaderboards. Writes only when they're new or changed. */
async function rememberSound(
  ctx: MutationCtx,
  guildId: string,
  soundId: string,
  sound: { name: string; emoji?: string },
) {
  const name = sound.name.trim().slice(0, 32) || "Sound";
  const emoji = sound.emoji ? sound.emoji.slice(0, 64) : undefined;
  const existing = await ctx.db
    .query("soundboardSounds")
    .withIndex("by_guild_sound", (q) => q.eq("guildId", guildId).eq("soundId", soundId))
    .unique();
  if (!existing) await ctx.db.insert("soundboardSounds", { guildId, soundId, name, emoji });
  else if (existing.name !== name || existing.emoji !== emoji) await ctx.db.patch(existing._id, { name, emoji });
}

/**
 * Someone played a soundboard sound in a voice channel Otto is in (Discord
 * only tells bots about sounds in their own voice channel). Counts it toward
 * every enabled soundboard tracker that counts in that channel and counts
 * that sound. Every play counts: Discord's own cooldown keeps it from being
 * spammed.
 */
export const recordSound = botMutation({
  args: {
    guildId: v.string(),
    channelId: v.string(),
    /** The channel, then its category, for channel filters. Missing = just `channelId`. */
    channelPath: v.optional(v.array(v.string())),
    /** The sound's id: a snowflake for server sounds, a small number for Discord's own. */
    soundId: v.string(),
    /**
     * The sound's name and emoji, when it's this server's or one of Discord's.
     * Missing for sounds from other servers: those count, as "Sounds from other servers".
     */
    sound: v.optional(v.object({ name: v.string(), emoji: v.optional(v.string()) })),
    player: vProfile,
  },
  handler: async (ctx, args) => {
    const guild = await requireGuild(ctx, args.guildId);
    if (!guild.active) return { counted: [] };
    const trackers = (await trackersFor(ctx, args.guildId)).filter(
      (t) =>
        trackerKind(t) === "soundboard" &&
        t.enabled &&
        countsInChannel(t, args.channelPath ?? [args.channelId]) &&
        ((t.sounds ?? []).length === 0 || t.sounds!.some((s) => s.id === args.soundId)),
    );
    const at = Date.now();
    const counted: string[] = [];
    const otherSound = args.sound === undefined;
    const key = soundKey({ soundId: args.soundId, otherSound });
    for (const tracker of trackers) {
      const buckets = bucketsFor(at, guild.timezone, guild.weekStart);
      await ctx.db.insert("trackerEvents", {
        guildId: args.guildId,
        trackerId: tracker._id,
        // Plays aren't messages; this just has to be unique per play.
        messageId: `sound:${at}:${args.soundId}`,
        channelId: args.channelId,
        reactorId: args.player.userId,
        targetId: args.player.userId,
        at,
        buckets,
        soundId: args.soundId,
        ...(otherSound ? { otherSound } : {}),
      });
      await adjustTotals(ctx, tracker, args.player.userId, buckets, 1, {}, undefined, { [key]: 1 });
      await addSoundPlay(ctx, tracker, args.player.userId, key, buckets);
      counted.push(tracker.name);
    }
    if (counted.length > 0) {
      await upsertProfile(ctx, args.player);
      if (args.sound) await rememberSound(ctx, args.guildId, args.soundId, args.sound);
    }
    return { counted };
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
    const reactorTotals = await ctx.db
      .query("trackerReactorTotals")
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
    const boards = await ctx.db
      .query("trackerEmojiTotals")
      .withIndex("by_board", (q) => q.eq("trackerId", trackerId))
      .take(PAGE);
    const soundTotals = await ctx.db
      .query("trackerSoundTotals")
      .withIndex("by_tracker", (q) => q.eq("trackerId", trackerId))
      .take(PAGE);
    const soundPlayers = await ctx.db
      .query("trackerSoundPlayers")
      .withIndex("by_tracker", (q) => q.eq("trackerId", trackerId))
      .take(PAGE);
    const all = [totals, reactorTotals, events, backfills, boards, soundTotals, soundPlayers];
    for (const row of all.flat()) await ctx.db.delete(row._id);
    if (all.some((rows) => rows.length === PAGE)) {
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
      // Emoji totals go too. Counting adds them back up as it fills the rows.
      const boards = await ctx.db
        .query("trackerEmojiTotals")
        .withIndex("by_board", (q) => q.eq("trackerId", trackerId))
        .take(PAGE);
      // "Top sounds" is counted again from the events too.
      const soundTotals = await ctx.db
        .query("trackerSoundTotals")
        .withIndex("by_tracker", (q) => q.eq("trackerId", trackerId))
        .take(PAGE);
      const soundPlayers = await ctx.db
        .query("trackerSoundPlayers")
        .withIndex("by_tracker", (q) => q.eq("trackerId", trackerId))
        .take(PAGE);
      const cleared = [totals, boards, soundTotals, soundPlayers];
      for (const row of cleared.flat()) await ctx.db.delete(row._id);
      await ctx.scheduler.runAfter(0, internal.trackers.rebuildTracker, {
        trackerId,
        phase: cleared.some((rows) => rows.length === PAGE) ? "clear" : "count",
        cursor: null,
      });
      return;
    }
    const guild = await requireGuild(ctx, tracker.guildId);
    const page = await ctx.db
      .query("trackerEvents")
      .withIndex("by_tracker", (q) => q.eq("trackerId", trackerId))
      .paginate({ cursor: cursor ?? null, numItems: PAGE });
    const hasEmojis = countsEmoji(trackerKind(tracker));
    const isSound = trackerKind(tracker) === "soundboard";
    const boards = boardChanges(tracker);
    for (const event of page.page) {
      const buckets = bucketsFor(event.at, guild.timezone, guild.weekStart);
      const emojis = hasEmojis ? eventEmojis(event, tracker) : [];
      await ctx.db.patch(event._id, { buckets, ...(hasEmojis ? { emojis } : {}) });
      const sounds = isSound ? { [soundKey(event)]: 1 } : {};
      await adjustTotals(ctx, tracker, event.targetId, buckets, 1, eachEmoji(emojis, 1), boards, sounds);
      if (isSound) await addSoundPlay(ctx, tracker, event.targetId, soundKey(event), buckets);
    }
    await flushBoardChanges(ctx, boards);
    if (!page.isDone) {
      await ctx.scheduler.runAfter(0, internal.trackers.rebuildTracker, {
        trackerId,
        phase: "count",
        cursor: page.continueCursor,
      });
    } else if (tracker.showTopReactors) {
      // The events moved to new days and weeks: count "Top reactors" again from them.
      await startTopReactors(ctx, tracker);
    }
  },
});

// ------------------------------------------------- emoji breakdowns

const FILL_PAGE = 100;

/**
 * One-time job: give every reaction (and emoji use) tracker's leaderboard rows their per-emoji
 * breakdown, from the counted events. Leaves the counts alone, so boards keep
 * working while it runs. Run once after deploying breakdowns:
 * `npx convex run trackers:fillEmojiBreakdowns`. Safe to run again.
 */
export const fillEmojiBreakdowns = internalMutation({
  args: {},
  handler: async (ctx) => {
    let started = 0;
    for await (const tracker of ctx.db.query("trackers")) {
      if (!countsEmoji(trackerKind(tracker))) continue;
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
 * "clear" starts each row's breakdown from empty. "boards" then drops the
 * tracker's emoji totals, which no longer match the emptied rows. "count"
 * adds every event from before the clear finished; reactions after that are
 * counted live into the emptied rows, so nothing is counted twice. Emoji
 * totals are added up again from the rows as counting reaches each board.
 */
export const fillTrackerBreakdown = internalMutation({
  args: {
    trackerId: v.id("trackers"),
    phase: v.union(v.literal("clear"), v.literal("boards"), v.literal("count")),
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
        phase: page.isDone ? "boards" : "clear",
        cursor: page.isDone ? null : page.continueCursor,
        ...(page.isDone ? { before: Date.now() } : {}),
      });
      return;
    }
    if (phase === "boards") {
      const boards = await ctx.db
        .query("trackerEmojiTotals")
        .withIndex("by_board", (q) => q.eq("trackerId", trackerId))
        .take(PAGE);
      for (const row of boards) await ctx.db.delete(row._id);
      await ctx.scheduler.runAfter(0, internal.trackers.fillTrackerBreakdown, {
        trackerId,
        phase: boards.length === PAGE ? "boards" : "count",
        cursor: null,
        before,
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
    const boards = boardChanges(tracker);
    for (const { userId, bucket, emojis } of rows.values()) {
      await adjustTotals(ctx, tracker, userId, [bucket], 0, emojis, boards);
    }
    await flushBoardChanges(ctx, boards);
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

// ---------------------------------------------------- board emoji totals

/**
 * Add up a big board's emoji totals when it first needs a totals row (see
 * `flushBoardChanges`). If another run made the row first, changes since then
 * are already in it.
 */
export const startBoardTotals = internalMutation({
  args: { trackerId: v.id("trackers"), period: vPeriod, bucket: v.string() },
  handler: async (ctx, { trackerId, period, bucket }) => {
    const tracker = await ctx.db.get(trackerId);
    if (!tracker || !keepsBoardTotals(tracker) || (await boardTotalsRow(ctx, trackerId, period, bucket))) return;
    const rows = await ctx.db
      .query("trackerTotals")
      .withIndex("by_board", (q) => q.eq("trackerId", trackerId).eq("period", period).eq("bucket", bucket))
      .collect();
    await writeBoardTotals(ctx, tracker.guildId, trackerId, period, bucket, rows);
  },
});

/**
 * One-time job: give every board of every multi-emoji tracker its emoji totals,
 * added up from the people's breakdowns. After that, counting keeps them up
 * to date. Run once after deploying emoji totals:
 * `npx convex run trackers:fillEmojiTotals`. Safe to run again.
 */
export const fillEmojiTotals = internalMutation({
  args: {},
  handler: async (ctx) => {
    let started = 0;
    for await (const tracker of ctx.db.query("trackers")) {
      if (!keepsBoardTotals(tracker)) continue;
      await ctx.scheduler.runAfter(0, internal.trackers.fillTrackerEmojiTotals, { trackerId: tracker._id });
      started++;
    }
    return { started };
  },
});

/**
 * A tracker's emoji list went from one emoji to several or back. Drops its
 * emoji totals a page at a time, so no row left from before counts on. Going
 * to several, totals start from then on: past boards stay without a row and
 * show no totals line, and each board counting touches next (this week, this
 * month, all time) is added up from its rows on that first write (see
 * `flushBoardChanges`). Rows that write makes before this runs are dropped
 * too, and made again on the next write.
 */
export const resetBoardTotals = internalMutation({
  args: { trackerId: v.id("trackers") },
  handler: async (ctx, { trackerId }) => {
    const boards = await ctx.db
      .query("trackerEmojiTotals")
      .withIndex("by_board", (q) => q.eq("trackerId", trackerId))
      .take(PAGE);
    for (const row of boards) await ctx.db.delete(row._id);
    if (boards.length === PAGE) {
      await ctx.scheduler.runAfter(0, internal.trackers.resetBoardTotals, { trackerId });
    }
  },
});

/** About how many leaderboard rows one run of `fillTrackerEmojiTotals` reads. */
const FILL_ROWS = 2000;

/** The first board after `after` that has rows, in index order (or the very first). */
async function nextBoard(ctx: MutationCtx, trackerId: Id<"trackers">, after?: Bucket) {
  const boards = () => ctx.db.query("trackerTotals");
  const row = !after
    ? await boards()
        .withIndex("by_board", (q) => q.eq("trackerId", trackerId))
        .first()
    : ((await boards()
        .withIndex("by_board", (q) =>
          q.eq("trackerId", trackerId).eq("period", after.period).gt("bucket", after.bucket),
        )
        .first()) ??
      (await boards()
        .withIndex("by_board", (q) => q.eq("trackerId", trackerId).gt("period", after.period))
        .first()));
  return row ? { period: row.period, bucket: row.bucket } : null;
}

/**
 * Add up each of a tracker's boards in turn, a board at a time so each sum
 * matches its rows exactly. If a board has rows from before breakdowns, it
 * starts `fillTrackerBreakdown` instead, which fills those in and adds up
 * every board again as it goes.
 */
export const fillTrackerEmojiTotals = internalMutation({
  args: { trackerId: v.id("trackers"), after: v.optional(vBucket) },
  handler: async (ctx, { trackerId, after }) => {
    const tracker = await ctx.db.get(trackerId);
    if (!tracker || !keepsBoardTotals(tracker)) return;
    let position = after;
    let read = 0;
    while (read < FILL_ROWS) {
      const board = await nextBoard(ctx, trackerId, position);
      if (!board) return;
      const rows = await ctx.db
        .query("trackerTotals")
        .withIndex("by_board", (q) =>
          q.eq("trackerId", trackerId).eq("period", board.period).eq("bucket", board.bucket),
        )
        .collect();
      read += rows.length;
      const { complete } = await writeBoardTotals(ctx, tracker.guildId, trackerId, board.period, board.bucket, rows);
      if (!complete) {
        await ctx.scheduler.runAfter(0, internal.trackers.fillTrackerBreakdown, { trackerId, phase: "clear" });
        return;
      }
      position = board;
    }
    await ctx.scheduler.runAfter(0, internal.trackers.fillTrackerEmojiTotals, { trackerId, after: position });
  },
});
