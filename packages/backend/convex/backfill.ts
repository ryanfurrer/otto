/**
 * Count past messages: reads a server's message history and counts reactions,
 * phrases or emoji use that happened before the tracker existed (or while the bot was
 * offline).
 *
 * Each run is a scheduled action that reads up to RUN_PAGES pages (100
 * messages each), records what it found, then saves its progress once and
 * schedules the next run. Saving once per run, and keeping the job's row small
 * (the channel list lives in `backfillChannels`), keeps database traffic low:
 * the dashboard re-reads the row every time it changes. Events are deduped the
 * same way live ones are, so running it again never counts anything twice.
 */
import { v } from "convex/values";
import { internal } from "./_generated/api";
import type { Doc, Id } from "./_generated/dataModel";
import {
  internalMutation,
  internalQuery,
  type MutationCtx,
  type QueryCtx,
} from "./_generated/server";
import { internalAction, reportError } from "./lib/reportError";
import { audit } from "./lib/audit";
import {
  type ApiChannel,
  type ApiGuild,
  botReadAccess,
  CHANNEL,
  DiscordApiError,
  discordRequest,
  MESSAGE_CHANNEL_TYPES,
  THREAD_PARENT_TYPES,
  memberAccessIn,
  type MemberAccess,
  postMessage,
  isAccessError,
} from "./lib/discord";
import { countsInChannel } from "./lib/channels";
import { emojiKey } from "./lib/emoji";
import { trackerEmojisIn } from "./lib/emojiText";
import { optionalEnv } from "./lib/env";
import { fail, managerMutation, managerQuery } from "./lib/functions";
import { isOwner, limit } from "./lib/limits";
import { bucketsFor, type Bucket, vWeekStart } from "./lib/periods";
import { matchesTracker } from "./lib/pattern";
import { adjustReactorTotals, liveReactorRun } from "./lib/topReactors";
import { adjustRows } from "./lib/boards";
import {
  adjustTotals,
  boardChanges,
  countsEmoji,
  eachEmoji,
  flushBoardChanges,
  trackerEmojis,
  trackerKind,
  trackerPhrases,
  upsertProfile,
  vProfile,
  type EmojiDeltas,
} from "./trackers";

const DAY = 24 * 60 * 60 * 1000;
const WEEK = 7 * DAY;
const RANGES = { "30d": 30 * DAY, "90d": 90 * DAY, "1y": 365 * DAY } as const;
/** A running job that hasn't made progress in this long has died (deploy, crash). */
const STALL_MS = 15 * 60 * 1000;
/**
 * Events per mutation. Small enough to stay well under Convex's write limits
 * and to finish quickly, since live counting writes the same leaderboard rows
 * (see `record`).
 */
const CHUNK = 50;
/** Most pages one run reads before saving progress. */
const RUN_PAGES = 30;
/** Save progress at least this often, so the dashboard keeps moving. */
const RUN_MS = 15_000;
/** Channels saved per mutation when a job starts. */
const CHANNEL_BATCH = 500;
/** Runs that read fewer messages than this are cheap, so they don't count toward the weekly limit. */
const FREE_RUN_MESSAGES = 1_000;
/** Wait this long before redoing a page whose counts couldn't be saved. */
const CONFLICT_RETRY_MS = 5_000;
/** Pages of archived threads to list per channel (100 each). */
const MAX_THREAD_PAGES = 20;

export const vRange = v.union(v.literal("30d"), v.literal("90d"), v.literal("1y"), v.literal("all"));
const RANGE_LABELS = { "30d": "last 30 days", "90d": "last 90 days", "1y": "last year", all: "all time" } as const;

/** When the job finishes: DM whoever started it (default), post in a channel, or say nothing. */
export const vNotify = v.union(v.literal("dm"), v.literal("channel"), v.literal("off"));

function channelCountOf(job: Doc<"backfills">) {
  return job.channelCount ?? job.channels?.length ?? 0;
}

function isStalled(job: Doc<"backfills">) {
  return job.status === "running" && Date.now() - job.updatedAt > STALL_MS;
}

function publicBackfill(job: Doc<"backfills">) {
  const stalled = isStalled(job);
  return {
    _id: job._id,
    trackerId: job.trackerId,
    status: stalled ? ("failed" as const) : job.status,
    since: job.since,
    channelCount: channelCountOf(job),
    channelIndex: job.channelIndex,
    currentChannel: job.currentChannel ?? job.channels?.[job.channelIndex]?.name,
    scanned: job.scanned,
    counted: job.counted,
    maxMessages: job.maxMessages,
    stoppedAtLimit: job.stoppedAtLimit ?? false,
    skipped: job.skipped,
    error: stalled ? "Stopped making progress." : job.error,
    startedAt: job.startedAt,
    finishedAt: job.finishedAt,
    alert: job.alert?.type,
    alertError: job.alertError,
  };
}

export type PublicBackfill = ReturnType<typeof publicBackfill>;

/**
 * This server's runs in the last 7 days that count toward its weekly limit,
 * newest first. The owner's runs, and small runs, are free. A running job
 * starts counting once it has read FREE_RUN_MESSAGES.
 */
async function runsThisWeek(ctx: { db: QueryCtx["db"] }, guildId: string, now: number) {
  const jobs = await ctx.db
    .query("backfills")
    .withIndex("by_guild", (q) => q.eq("guildId", guildId).gte("startedAt", now - WEEK))
    .order("desc")
    .take(200);
  return jobs.filter((job) => !isOwner(job.startedBy) && job.scanned >= FREE_RUN_MESSAGES);
}

/** How many more runs this server has this week, and how much each can read. Null = no limits (Otto's owner). */
async function allowanceFor(ctx: { db: QueryCtx["db"] }, guildId: string, actorId: string) {
  if (isOwner(actorId)) return null;
  const now = Date.now();
  const [perWeek, maxMessages, runs] = await Promise.all([
    limit(ctx, "backfillsPerWeek", guildId),
    limit(ctx, "backfillMaxMessages", guildId),
    runsThisWeek(ctx, guildId, now),
  ]);
  const left = Math.max(perWeek - runs.length, 0);
  // A run frees up when the newest one past the limit is 7 days old.
  const blocking = left === 0 ? runs[perWeek - 1] : undefined;
  return { perWeek, left, maxMessages, nextAt: blocking ? blocking.startedAt + WEEK : null };
}

/** "once", "twice", "3 times" */
function timesText(n: number) {
  return n === 1 ? "once" : n === 2 ? "twice" : `${n} times`;
}

/** "in 3 hours", "in 2 days" */
function waitText(ms: number) {
  const hours = Math.max(1, Math.ceil(ms / (60 * 60 * 1000)));
  if (hours < 24) return `in ${hours} hour${hours === 1 ? "" : "s"}`;
  const days = Math.ceil(hours / 24);
  return `in ${days} day${days === 1 ? "" : "s"}`;
}

/** Mark a job finished, tell whoever asked (if `notify`), and clear its channel list. */
async function endJob(
  ctx: MutationCtx,
  job: Doc<"backfills">,
  fields: { status: "done" | "failed" | "cancelled"; error?: string; stoppedAtLimit?: boolean },
  notify: boolean,
) {
  const now = Date.now();
  await ctx.db.patch(job._id, { ...fields, finishedAt: now, updatedAt: now });
  if (notify && job.alert) await ctx.scheduler.runAfter(0, internal.backfill.sendAlert, { backfillId: job._id });
  await ctx.scheduler.runAfter(0, internal.backfill.dropChannels, { backfillId: job._id });
}

/** Start counting past messages for a tracker. */
export const start = managerMutation({
  args: {
    trackerId: v.id("trackers"),
    range: vRange,
    notify: v.optional(vNotify),
    /** For `notify: "channel"`. */
    notifyChannelId: v.optional(v.string()),
  },
  handler: async (ctx, { guildId, trackerId, range, notify = "dm", notifyChannelId }) => {
    const tracker = await ctx.db.get(trackerId);
    if (!tracker || tracker.guildId !== guildId) fail("NOT_FOUND", "That tracker doesn't exist anymore.");
    if (!tracker.enabled) fail("INVALID", "Turn the tracker on first.");
    if (trackerKind(tracker) === "soundboard") {
      fail("INVALID", "Discord doesn't keep a history of soundboard sounds, so there are no past ones to count.");
    }
    if (notify === "channel" && !notifyChannelId) fail("INVALID", "Pick a channel for the alert.");

    const recent = await ctx.db
      .query("backfills")
      .withIndex("by_guild", (q) => q.eq("guildId", guildId))
      .order("desc")
      .take(20);
    for (const job of recent) {
      if (job.status !== "running") continue;
      if (isStalled(job)) {
        await endJob(ctx, job, { status: "failed", error: "Stopped making progress." }, false);
        continue;
      }
      // One at a time per server keeps us well inside Discord's rate limits.
      const other = job.trackerId === trackerId ? "this tracker" : "another tracker";
      fail("BUSY", `Otto is already counting past messages for ${other}. Wait for it to finish or cancel it.`);
    }

    const now = Date.now();
    const allowance = await allowanceFor(ctx, guildId, ctx.actor.discordId);
    if (allowance && allowance.left === 0) {
      fail(
        "LIMIT",
        allowance.perWeek === 0
          ? "Counting past messages is turned off for this server."
          : `This server has counted past messages ${timesText(allowance.perWeek)} this week. You can start another ${waitText((allowance.nextAt ?? now) - now)}.`,
      );
    }

    const id = await ctx.db.insert("backfills", {
      guildId,
      trackerId,
      status: "running",
      since: range === "all" ? undefined : now - RANGES[range],
      channelCount: 0,
      channelIndex: 0,
      scanned: 0,
      counted: 0,
      maxMessages: allowance?.maxMessages,
      skipped: [],
      startedAt: now,
      updatedAt: now,
      startedBy: ctx.actor.discordId,
      alert:
        notify === "dm"
          ? { type: "dm", userId: ctx.actor.discordId }
          : notify === "channel"
            ? { type: "channel", channelId: notifyChannelId! }
            : undefined,
    });
    await ctx.scheduler.runAfter(0, internal.backfill.prepare, { backfillId: id });
    await audit(ctx, guildId, ctx.actor, "tracker.backfill", `${tracker.emojiDisplay} ${tracker.name} (${RANGE_LABELS[range]})`);
    return id;
  },
});

export const cancel = managerMutation({
  args: { backfillId: v.id("backfills") },
  handler: async (ctx, { guildId, backfillId }) => {
    const job = await ctx.db.get(backfillId);
    if (!job || job.guildId !== guildId) fail("NOT_FOUND", "That job doesn't exist.");
    if (job.status !== "running") return;
    await endJob(ctx, job, { status: "cancelled" }, false);
  },
});

/** The most recent job for each tracker in the server. */
export const latest = managerQuery({
  args: {},
  handler: async (ctx, { guildId }) => {
    const jobs = await ctx.db
      .query("backfills")
      .withIndex("by_guild", (q) => q.eq("guildId", guildId))
      .order("desc")
      .take(100);
    const byTracker = new Map<Id<"trackers">, PublicBackfill>();
    for (const job of jobs) {
      if (!byTracker.has(job.trackerId)) byTracker.set(job.trackerId, publicBackfill(job));
    }
    return [...byTracker.values()];
  },
});

/** Runs left this week and how much each can read, for the "Count past messages" dialog. Null = no limits. */
export const allowance = managerQuery({
  args: {},
  handler: async (ctx, { guildId }) => allowanceFor(ctx, guildId, ctx.actor.discordId),
});

// ------------------------------------------------------------- internals

/** What a run needs: the job, its tracker and server, and the next channels to read. */
export const context = internalQuery({
  args: { backfillId: v.id("backfills") },
  handler: async (ctx, { backfillId }) => {
    const job = await ctx.db.get(backfillId);
    if (!job || job.status !== "running") return null;
    const tracker = await ctx.db.get(job.trackerId);
    if (!tracker) return null;
    const guild = await ctx.db
      .query("guilds")
      .withIndex("by_guildId", (q) => q.eq("guildId", job.guildId))
      .unique();
    if (!guild) return null;
    // One run moves through at most RUN_PAGES channels.
    const channels = job.channels
      ? job.channels.slice(job.channelIndex, job.channelIndex + RUN_PAGES + 1)
      : (
          await ctx.db
            .query("backfillChannels")
            .withIndex("by_backfill", (q) => q.eq("backfillId", backfillId).gte("index", job.channelIndex))
            .take(RUN_PAGES + 1)
        ).map((c) => ({ id: c.channelId, name: c.name }));
    return {
      job,
      tracker,
      managerRoleIds: guild.managerRoleIds,
      timezone: guild.timezone,
      weekStart: guild.weekStart,
      channelCount: channelCountOf(job),
      channels,
    };
  },
});

/** Save part of the channel list. False if the job was cancelled meanwhile. */
export const addChannels = internalMutation({
  args: {
    backfillId: v.id("backfills"),
    from: v.number(),
    channels: v.array(v.object({ id: v.string(), name: v.string() })),
  },
  handler: async (ctx, { backfillId, from, channels }) => {
    const job = await ctx.db.get(backfillId);
    if (!job || job.status !== "running") return false;
    for (const [i, channel] of channels.entries()) {
      await ctx.db.insert("backfillChannels", { backfillId, index: from + i, channelId: channel.id, name: channel.name });
    }
    return true;
  },
});

/** The channel list is saved: note its size and start reading. */
export const setChannels = internalMutation({
  args: {
    backfillId: v.id("backfills"),
    channelCount: v.number(),
    firstChannel: v.optional(v.string()),
    /** Channels in the filter that Otto can't read. */
    skipped: v.array(v.string()),
  },
  handler: async (ctx, { backfillId, channelCount, firstChannel, skipped }) => {
    const job = await ctx.db.get(backfillId);
    if (!job || job.status !== "running") return;
    await ctx.db.patch(backfillId, { channelCount, currentChannel: firstChannel, skipped, updatedAt: Date.now() });
    await ctx.scheduler.runAfter(0, internal.backfill.step, { backfillId });
  },
});

export const finish = internalMutation({
  args: {
    backfillId: v.id("backfills"),
    status: v.union(v.literal("done"), v.literal("failed")),
    error: v.optional(v.string()),
  },
  handler: async (ctx, { backfillId, status, error }) => {
    const job = await ctx.db.get(backfillId);
    if (!job || job.status !== "running") return;
    await endJob(ctx, job, { status, error }, true);
  },
});

/** Delete a finished job's channel list, a batch at a time. */
export const dropChannels = internalMutation({
  args: { backfillId: v.id("backfills") },
  handler: async (ctx, { backfillId }) => {
    const rows = await ctx.db
      .query("backfillChannels")
      .withIndex("by_backfill", (q) => q.eq("backfillId", backfillId))
      .take(CHANNEL_BATCH);
    for (const row of rows) await ctx.db.delete(row._id);
    if (rows.length === CHANNEL_BATCH) {
      await ctx.scheduler.runAfter(0, internal.backfill.dropChannels, { backfillId });
    }
  },
});

export const alertContext = internalQuery({
  args: { backfillId: v.id("backfills") },
  handler: async (ctx, { backfillId }) => {
    const job = await ctx.db.get(backfillId);
    if (!job?.alert || job.status === "running") return null;
    const tracker = await ctx.db.get(job.trackerId);
    const guild = await ctx.db
      .query("guilds")
      .withIndex("by_guildId", (q) => q.eq("guildId", job.guildId))
      .unique();
    if (!tracker || !guild) return null;
    return { job, tracker, guildName: guild.name };
  },
});

export const setAlertError = internalMutation({
  args: { backfillId: v.id("backfills"), error: v.string() },
  handler: async (ctx, { backfillId, error }) => {
    await ctx.db.patch(backfillId, { alertError: error });
  },
});

const vEvent = v.object({
  messageId: v.string(),
  channelId: v.string(),
  reactorId: v.string(),
  targetId: v.string(),
  at: v.number(),
  /** Reaction and emoji use trackers: which of the tracker's emoji they used. */
  emojis: v.optional(v.array(v.string())),
  /** Emoji use trackers: from a reaction, not the message's text. */
  reacted: v.optional(v.boolean()),
});

/**
 * Record found events. Returns how many were new, or null if the job was
 * cancelled. Progress is saved separately, once per run (see `save`).
 */
export const record = internalMutation({
  args: {
    backfillId: v.id("backfills"),
    events: v.array(vEvent),
    profiles: v.array(vProfile),
    /** The server's, so each event lands in the right day, week and month. */
    timezone: v.string(),
    weekStart: vWeekStart,
  },
  handler: async (ctx, { backfillId, events, profiles, timezone, weekStart }) => {
    const job = await ctx.db.get(backfillId);
    if (!job || job.status !== "running") return null;
    const tracker = await ctx.db.get(job.trackerId);
    if (!tracker) return null;

    let added = 0;
    // Emoji totals change with the rows; each board's is written once, at the end.
    const boards = boardChanges(tracker);
    // Add up each leaderboard row's change first, then write each row once.
    // Live counting touches the same rows (an active member's all-time total),
    // so fewer, quicker writes mean fewer write conflicts with it.
    const deltas = new Map<string, { userId: string; bucket: Bucket; count: number; emojis: EmojiDeltas }>();
    // The same for "Top reactors" rows, while the tracker shows them.
    const reactorRun = trackerKind(tracker) === "reaction" ? (liveReactorRun(tracker) ?? undefined) : undefined;
    const reactorTotals = new Map<string, { userId: string; bucket: Bucket; count: number; emojis: EmojiDeltas }>();
    const addTo = (
      rows: typeof deltas,
      userId: string,
      buckets: Bucket[],
      emojis: string[],
    ) => {
      for (const bucket of buckets) {
        const key = `${userId}|${bucket.period}|${bucket.bucket}`;
        const row = rows.get(key) ?? { userId, bucket, count: 0, emojis: {} };
        row.count++;
        for (const emoji of emojis) row.emojis[emoji] = (row.emojis[emoji] ?? 0) + 1;
        rows.set(key, row);
      }
    };
    for (const event of events) {
      const duplicate = await ctx.db
        .query("trackerEvents")
        .withIndex("by_tracker_message_reactor", (q) =>
          q.eq("trackerId", tracker._id).eq("messageId", event.messageId).eq("reactorId", event.reactorId),
        )
        .first();
      if (duplicate) {
        // Counted live already. Note any other emoji they used, so removing one doesn't uncount.
        if (event.emojis) {
          const have = duplicate.emojis ?? [tracker.emoji];
          const merged = [...new Set([...have, ...event.emojis])];
          if (merged.length > have.length) {
            await ctx.db.patch(duplicate._id, { emojis: merged });
            const added = merged.filter((e) => !have.includes(e));
            await adjustTotals(ctx, tracker, duplicate.targetId, duplicate.buckets, 0, eachEmoji(added, 1), boards);
            await adjustReactorTotals(ctx, tracker, duplicate, 0, eachEmoji(added, 1));
          }
        }
        continue;
      }
      const buckets = bucketsFor(event.at, timezone, weekStart);
      // Same as live counting: a reaction event without emoji means the first one.
      const emojis = countsEmoji(trackerKind(tracker)) ? (event.emojis ?? [tracker.emoji]) : [];
      await ctx.db.insert("trackerEvents", {
        guildId: job.guildId,
        trackerId: tracker._id,
        ...event,
        buckets,
        reactorRun,
      });
      addTo(deltas, event.targetId, buckets, emojis);
      if (reactorRun !== undefined) addTo(reactorTotals, event.reactorId, buckets, emojis);
      added++;
    }
    for (const { userId, bucket, count, emojis } of deltas.values()) {
      await adjustTotals(ctx, tracker, userId, [bucket], count, emojis, boards);
    }
    await flushBoardChanges(ctx, boards);
    for (const { userId, bucket, count, emojis } of reactorTotals.values()) {
      await adjustRows(ctx, "trackerReactorTotals", job.guildId, tracker._id, userId, [bucket], count, emojis);
    }
    // Only fill in people we haven't seen: the bot's live profiles have server nicknames.
    for (const profile of profiles) await upsertProfile(ctx, profile, { overwrite: false });
    return added;
  },
});

/** Save a run's progress, then schedule the next run or end the job. */
export const save = internalMutation({
  args: {
    backfillId: v.id("backfills"),
    channelIndex: v.number(),
    /** Message id to continue before, within the current channel. */
    before: v.optional(v.string()),
    /** Read and counted in this run. */
    scanned: v.number(),
    counted: v.number(),
    /** Channels this run couldn't read. */
    skipped: v.array(v.string()),
    /** Run again after this long (rate limited, or a write conflict). Default: right away. */
    retryInMs: v.optional(v.number()),
    end: v.optional(v.union(v.literal("done"), v.literal("limit"), v.literal("failed"))),
    error: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    const job = await ctx.db.get(args.backfillId);
    if (!job || job.status !== "running") return;
    let currentChannel = job.currentChannel;
    if (args.channelIndex !== job.channelIndex) {
      currentChannel = job.channels
        ? job.channels[args.channelIndex]?.name
        : (
            await ctx.db
              .query("backfillChannels")
              .withIndex("by_backfill", (q) => q.eq("backfillId", job._id).eq("index", args.channelIndex))
              .unique()
          )?.name;
    }
    await ctx.db.patch(job._id, {
      channelIndex: args.channelIndex,
      before: args.before,
      currentChannel,
      scanned: job.scanned + args.scanned,
      counted: job.counted + args.counted,
      skipped: args.skipped.length ? [...job.skipped, ...args.skipped] : job.skipped,
      updatedAt: Date.now(),
    });
    if (args.end === "failed") {
      await endJob(ctx, job, { status: "failed", error: args.error }, true);
    } else if (args.end) {
      await endJob(ctx, job, { status: "done", stoppedAtLimit: args.end === "limit" || undefined }, true);
    } else {
      await ctx.scheduler.runAfter(args.retryInMs ?? 0, internal.backfill.step, { backfillId: job._id });
    }
  },
});

// ---------------------------------------------------------------- actions

type ApiUser = { id: string; username: string; global_name?: string | null; avatar?: string | null; bot?: boolean };
type ApiReaction = { emoji: { id: string | null; name: string | null }; count: number };
type ApiMessage = {
  id: string;
  type: number;
  content: string;
  timestamp: string;
  author: ApiUser;
  webhook_id?: string;
  reactions?: ApiReaction[];
};

/** Default messages and replies. Everything else is a system message. */
const COUNTED_TYPES = new Set([0, 19]);

function profileOf(user: ApiUser): typeof vProfile.type {
  return {
    userId: user.id,
    username: user.username,
    displayName: user.global_name ?? user.username,
    avatarUrl: user.avatar
      ? `https://cdn.discordapp.com/avatars/${user.id}/${user.avatar}.png?size=128`
      : undefined,
  };
}

/**
 * List what to scan: text, announcement, voice and stage chats, then threads
 * and forum posts, keeping only what the tracker's channel filter covers.
 * Channels Otto can't read are noted as skipped up front.
 */
export const prepare = internalAction({
  args: { backfillId: v.id("backfills") },
  handler: async (ctx, { backfillId }) => {
    const data = await ctx.runQuery(internal.backfill.context, { backfillId });
    if (!data) return;
    const { job, tracker } = data;
    try {
      const [guild, all] = await Promise.all([
        discordRequest<ApiGuild>(`/guilds/${job.guildId}`),
        discordRequest<ApiChannel[]>(`/guilds/${job.guildId}/channels`),
      ]);
      const canRead = await botReadAccess(guild);
      const byId = new Map(all.map((c) => [c.id, c]));
      /** The channel and its category. */
      const pathOf = (c: ApiChannel) => (c.parent_id ? [c.id, c.parent_id] : [c.id]);
      // Discord's order: categories by position, then channels within them.
      const order = (c: ApiChannel) => {
        const category = c.parent_id ? byId.get(c.parent_id) : undefined;
        return [category?.position ?? -1, c.position];
      };
      const sorted = [...all].sort((a, b) => {
        const [ca, pa] = order(a);
        const [cb, pb] = order(b);
        return ca - cb || pa - pb;
      });
      const wanted = sorted.filter((c) => countsInChannel(tracker, pathOf(c)));

      const channels: { id: string; name: string }[] = [];
      const skipped: string[] = [];
      for (const c of wanted) {
        if (!MESSAGE_CHANNEL_TYPES.includes(c.type)) continue;
        if (canRead(c)) channels.push({ id: c.id, name: c.name });
        else skipped.push(c.name);
      }

      // Threads follow their parent's filter and access.
      const parents = wanted.filter((c) => THREAD_PARENT_TYPES.includes(c.type));
      for (const c of parents) {
        if (!canRead(c) && (c.type === CHANNEL.forum || c.type === CHANNEL.media)) skipped.push(c.name);
      }
      const readableParents = new Set(parents.filter(canRead).map((c) => c.id));
      for (const thread of await listThreads(job.guildId, parents.filter(canRead), job.since)) {
        if (!thread.parent_id || !readableParents.has(thread.parent_id)) continue;
        if (!countsInChannel(tracker, [thread.id, ...pathOf(byId.get(thread.parent_id)!)])) continue;
        channels.push({ id: thread.id, name: thread.name });
      }

      for (let i = 0; i < channels.length; i += CHANNEL_BATCH) {
        const saved = await ctx.runMutation(internal.backfill.addChannels, {
          backfillId,
          from: i,
          channels: channels.slice(i, i + CHANNEL_BATCH),
        });
        if (!saved) return; // Cancelled.
      }
      await ctx.runMutation(internal.backfill.setChannels, {
        backfillId,
        channelCount: channels.length,
        firstChannel: channels[0]?.name,
        skipped,
      });
    } catch (error) {
      await ctx.runMutation(internal.backfill.finish, {
        backfillId,
        status: "failed",
        error: describe(error),
      });
    }
  },
});

type ApiThread = ApiChannel & { thread_metadata?: { archive_timestamp: string } };
type ThreadPage = { threads: ApiThread[]; members?: { id: string }[]; has_more?: boolean };
const PRIVATE_THREAD = 12;

/**
 * Active threads, plus archived public threads and archived private threads
 * Otto has joined. Threads archived before `since` are left out: everything in
 * them is older than the range.
 */
async function listThreads(guildId: string, parents: ApiChannel[], since: number | undefined) {
  const found = new Map<string, ApiThread>();
  const active = await discordRequest<ThreadPage>(`/guilds/${guildId}/threads/active`);
  const joined = new Set((active.members ?? []).map((m) => m.id));
  for (const t of active.threads) {
    if (t.type !== PRIVATE_THREAD || joined.has(t.id)) found.set(t.id, t);
  }

  const archivedSince = (t: ApiThread) =>
    since === undefined || !t.thread_metadata || Date.parse(t.thread_metadata.archive_timestamp) >= since;

  for (const parent of parents) {
    const lists = [`/channels/${parent.id}/threads/archived/public`];
    if (parent.type === CHANNEL.text) lists.push(`/channels/${parent.id}/users/@me/threads/archived/private`);
    for (const path of lists) {
      const byTime = path.endsWith("/public");
      let before: string | undefined;
      for (let page = 0; page < MAX_THREAD_PAGES; page++) {
        let result: ThreadPage;
        try {
          result = await discordRequest<ThreadPage>(
            `${path}?limit=100${before ? `&before=${encodeURIComponent(before)}` : ""}`,
          );
        } catch (error) {
          // No access to this channel's threads: leave them out.
          if (error instanceof DiscordApiError && (error.status === 403 || error.status === 404)) break;
          throw error;
        }
        const inRange = result.threads.filter(archivedSince);
        for (const t of inRange) found.set(t.id, t);
        const last = result.threads[result.threads.length - 1];
        // Public archives are newest-archived first, so one out of range means the rest are too.
        if (!result.has_more || !last || (byTime && inRange.length < result.threads.length)) break;
        before = byTime ? last.thread_metadata?.archive_timestamp : last.id;
        if (!before) break;
      }
    }
  }
  return [...found.values()];
}


/**
 * One run: read up to RUN_PAGES pages (100 messages each) through the
 * channels, recording what's found, then save progress once.
 */
export const step = internalAction({
  args: { backfillId: v.id("backfills") },
  handler: async (ctx, { backfillId }) => {
    const data = await ctx.runQuery(internal.backfill.context, { backfillId });
    if (!data) return;
    const { job, tracker, channels, channelCount } = data;

    const startedAt = Date.now();
    let index = job.channelIndex;
    let before = job.before;
    let scanned = 0;
    let counted = 0;
    const skipped: string[] = [];
    let access: ((userId: string) => Promise<boolean>) | undefined;
    const save = (rest: { retryInMs?: number; end?: "done" | "limit" | "failed"; error?: string } = {}) =>
      ctx.runMutation(internal.backfill.save, { backfillId, channelIndex: index, before, scanned, counted, skipped, ...rest });

    try {
      for (let page = 0; page < RUN_PAGES && Date.now() - startedAt < RUN_MS; page++) {
        if (index >= channelCount) break;
        if (job.maxMessages !== undefined && job.scanned + scanned >= job.maxMessages) {
          await save({ end: "limit" });
          return;
        }
        const channel = channels[index - job.channelIndex];
        if (!channel) break; // Past what this run loaded: the next run carries on.

        let messages: ApiMessage[];
        try {
          messages = await discordRequest<ApiMessage[]>(
            `/channels/${channel.id}/messages?limit=100${before ? `&before=${before}` : ""}`,
          );
        } catch (error) {
          // No access to this channel: note it and move on.
          if (error instanceof DiscordApiError && (error.status === 403 || error.status === 404)) {
            skipped.push(channel.name);
            index++;
            before = undefined;
            continue;
          }
          throw error;
        }

        // Newest first. Stop at the start of the range.
        const inRange = messages.filter((m) => job.since === undefined || Date.parse(m.timestamp) >= job.since);
        const reachedEnd = messages.length < 100 || inRange.length < messages.length;
        const countable = inRange.filter((m) => COUNTED_TYPES.has(m.type) && !m.author.bot && !m.webhook_id);

        const events: (typeof vEvent.type)[] = [];
        const profiles = new Map<string, typeof vProfile.type>();

        if (trackerKind(tracker) === "phrase") {
          const rule = {
            phrases: trackerPhrases(tracker),
            pattern: tracker.pattern,
            matchCase: tracker.matchCase ?? false,
          };
          for (const m of countable) {
            if (!matchesTracker(m.content, rule)) continue;
            events.push({
              messageId: m.id,
              channelId: channel.id,
              reactorId: m.author.id,
              targetId: m.author.id,
              at: Date.parse(m.timestamp),
            });
            profiles.set(m.author.id, profileOf(m.author));
          }
        } else if (trackerKind(tracker) === "emojiUse") {
          const keys = trackerEmojis(tracker).map((e) => e.emoji);
          for (const m of countable) {
            const used = trackerEmojisIn(m.content, keys);
            if (used.length > 0) {
              events.push({
                messageId: m.id,
                channelId: channel.id,
                reactorId: m.author.id,
                targetId: m.author.id,
                at: Date.parse(m.timestamp),
                emojis: used,
              });
              profiles.set(m.author.id, profileOf(m.author));
            }
            if (!tracker.countReactions) continue;
            // Reactions they added count too: each reactor once, not on their own message.
            const matching = (m.reactions ?? []).filter((r) => keys.includes(emojiKey(r.emoji)));
            const reactors = new Map<string, { user: ApiUser; emojis: Set<string> }>();
            for (const reaction of matching) {
              for (const user of await reactionUsers(channel.id, m.id, reaction)) {
                if (user.bot || user.id === m.author.id) continue;
                const entry = reactors.get(user.id) ?? { user, emojis: new Set<string>() };
                entry.emojis.add(emojiKey(reaction.emoji));
                reactors.set(user.id, entry);
              }
            }
            for (const { user, emojis } of reactors.values()) {
              events.push({
                messageId: m.id,
                channelId: channel.id,
                reactorId: user.id,
                targetId: user.id,
                at: Date.parse(m.timestamp),
                emojis: [...emojis],
                reacted: true,
              });
              profiles.set(user.id, profileOf(user));
            }
          }
        } else {
          const keys = new Set(trackerEmojis(tracker).map((e) => e.emoji));
          for (const m of countable) {
            // Skin tones are separate reactions on Discord; they all count as one emoji here.
            // Someone using two of the tracker's emoji still counts once.
            const matching = (m.reactions ?? []).filter((r) => keys.has(emojiKey(r.emoji)));
            if (matching.length === 0) continue;
            access ??= await accessChecker(job.guildId, tracker, data.managerRoleIds);
            const reactors = new Map<string, ApiUser>();
            const used = new Map<string, Set<string>>();
            for (const reaction of matching) {
              for (const user of await reactionUsers(channel.id, m.id, reaction)) {
                reactors.set(user.id, user);
                const set = used.get(user.id) ?? new Set();
                used.set(user.id, set.add(emojiKey(reaction.emoji)));
              }
            }
            for (const user of reactors.values()) {
              if (user.bot) continue;
              if (!tracker.allowSelf && user.id === m.author.id) continue;
              if (!(await access(user.id))) continue;
              events.push({
                messageId: m.id,
                channelId: channel.id,
                reactorId: user.id,
                targetId: m.author.id,
                at: Date.parse(m.timestamp),
                emojis: [...(used.get(user.id) ?? [])],
              });
              profiles.set(user.id, profileOf(user));
              profiles.set(m.author.id, profileOf(m.author));
            }
          }
        }

        // Most pages find nothing, so they skip the database entirely.
        for (let i = 0; i < events.length; i += CHUNK) {
          let added: number | null;
          try {
            added = await ctx.runMutation(internal.backfill.record, {
              backfillId,
              events: events.slice(i, i + CHUNK),
              profiles: i === 0 ? [...profiles.values()] : [],
              timezone: data.timezone,
              weekStart: data.weekStart,
            });
          } catch (error) {
            if (!isWriteConflict(error)) throw error;
            // Live counting kept writing the same rows. Redo this page shortly:
            // what was already saved is skipped, so nothing counts twice.
            await save({ retryInMs: CONFLICT_RETRY_MS });
            return;
          }
          if (added === null) return; // Cancelled.
          counted += added;
        }

        scanned += inRange.length;
        if (reachedEnd) {
          index++;
          before = undefined;
        } else {
          before = messages[messages.length - 1].id;
        }
      }
      await save(index >= channelCount ? { end: "done" } : {});
    } catch (error) {
      if (error instanceof DiscordApiError && error.status === 429) {
        // Still rate limited after retries: keep what this run read and try again in a bit.
        await save({ retryInMs: 30_000 });
        return;
      }
      await save({ end: "failed", error: describe(error) });
    }
  },
});

/** Tell whoever asked that a long job has finished or failed. */
export const sendAlert = internalAction({
  args: { backfillId: v.id("backfills") },
  handler: async (ctx, { backfillId }) => {
    const data = await ctx.runQuery(internal.backfill.alertContext, { backfillId });
    if (!data) return;
    const { job, tracker, guildName } = data;
    const alert = job.alert!;
    const content = alertText(job, `${tracker.emojiDisplay} **${tracker.name}**`, guildName);
    try {
      let channelId: string;
      if (alert.type === "dm") {
        const dm = await discordRequest<{ id: string }>("/users/@me/channels", {
          method: "POST",
          body: { recipient_id: alert.userId },
        });
        channelId = dm.id;
      } else {
        // Only post in a channel of the server the job belongs to.
        const channel = await discordRequest<{ guild_id?: string }>(`/channels/${alert.channelId}`);
        if (channel.guild_id !== job.guildId) throw new Error("That channel isn't in this server.");
        channelId = alert.channelId;
      }
      await postMessage(channelId, { content, allowed_mentions: { parse: [] } });
    } catch (error) {
      if (isAccessError(error)) console.warn("Backfill alert failed", error);
      else await reportError("Backfill alert failed", error);
      await ctx.runMutation(internal.backfill.setAlertError, {
        backfillId,
        error: alertFailure(alert.type, error),
      });
    }
  },
});

const numberFormat = new Intl.NumberFormat("en-US");

function alertText(job: Doc<"backfills">, label: string, guildName: string) {
  const days = job.since === undefined ? undefined : Math.round((job.startedAt - job.since) / DAY);
  const range =
    days === undefined ? "all time" : days >= 365 ? "last year" : `last ${days} days`;
  const found = `**${numberFormat.format(job.counted)}** new from **${numberFormat.format(job.scanned)}** messages`;
  const link = optionalEnv("SITE_URL")
    ? `\n[Open trackers](<${optionalEnv("SITE_URL")!.replace(/\/$/, "")}/g/${job.guildId}/trackers>)`
    : "";
  if (job.status === "done") {
    const channels = channelCountOf(job);
    const limitNote = job.stoppedAtLimit
      ? `\n-# Stopped at this server's limit of ${numberFormat.format(job.maxMessages ?? job.scanned)} messages, so it didn't read everything.`
      : "";
    const skipped = job.skipped.length
      ? `\n-# Skipped ${channelList(job.skipped)} (Otto can't read them)`
      : "";
    return (
      `✅ Finished counting past messages for ${label} (${range}) in **${guildName}**.\n` +
      `Found ${found} across ${channels} channel${channels === 1 ? "" : "s"} in ${duration((job.finishedAt ?? Date.now()) - job.startedAt)}.` +
      limitNote +
      skipped +
      link
    );
  }
  return (
    `⚠️ Counting past messages for ${label} (${range}) in **${guildName}** stopped early. ${job.error ?? "Something went wrong."}\n` +
    `It found ${found} first. Those counts are kept, and running it again won't count anything twice.` +
    link
  );
}

/** "#a, #b, #c and 4 more" */
function channelList(names: string[], max = 5) {
  const shown = names.slice(0, max).map((c) => `#${c}`).join(", ");
  return names.length > max ? `${shown} and ${names.length - max} more` : shown;
}

/** "less than a minute", "45 minutes", "2 hours 5 minutes". */
function duration(ms: number) {
  if (ms < 60_000) return "less than a minute";
  const minutes = Math.round(ms / 60_000);
  const hours = Math.floor(minutes / 60);
  const rest = minutes % 60;
  const plural = (n: number, unit: string) => `${n} ${unit}${n === 1 ? "" : "s"}`;
  if (hours === 0) return plural(minutes, "minute");
  return rest === 0 ? plural(hours, "hour") : `${plural(hours, "hour")} ${plural(rest, "minute")}`;
}

function alertFailure(type: "dm" | "channel", error: unknown) {
  if (error instanceof DiscordApiError) {
    // 50007: the person doesn't accept DMs from this server's members.
    if (error.body.includes("50007")) return "Couldn't DM you: your Discord privacy settings block DMs from this server.";
    if (error.status === 403) return "Otto isn't allowed to post in that channel.";
    if (error.status === 404) return type === "dm" ? "Couldn't DM you." : "That channel no longer exists.";
  }
  if (error instanceof Error && error.message === "That channel isn't in this server.") return error.message;
  return type === "dm" ? "Couldn't DM you." : "Couldn't post in that channel.";
}

/** Everyone who left this reaction, a page of 100 at a time. */
async function reactionUsers(channelId: string, messageId: string, reaction: ApiReaction) {
  const emoji = encodeURIComponent(
    reaction.emoji.id ? `${reaction.emoji.name ?? "_"}:${reaction.emoji.id}` : (reaction.emoji.name ?? ""),
  );
  const users: ApiUser[] = [];
  let after: string | undefined;
  for (;;) {
    const page = await discordRequest<ApiUser[]>(
      `/channels/${channelId}/messages/${messageId}/reactions/${emoji}?limit=100${after ? `&after=${after}` : ""}`,
    );
    users.push(...page);
    if (page.length < 100) return users;
    after = page[page.length - 1].id;
  }
}

/** Whether a reactor may use the tracker, following its "who can react" rule. */
async function accessChecker(guildId: string, tracker: Doc<"trackers">, managerRoleIds: string[]) {
  if (tracker.access !== "roles") return async () => true;
  const guild = await discordRequest<ApiGuild>(`/guilds/${guildId}`);
  const cache = new Map<string, MemberAccess>();
  return async (userId: string) => {
    let member = cache.get(userId);
    if (!member) {
      member = await memberAccessIn(guild, userId);
      cache.set(userId, member);
    }
    // People who have left can't be checked, so they don't count.
    if (!member.isMember) return false;
    const isManager = member.isAdmin || member.roleIds.some((r) => managerRoleIds.includes(r));
    return isManager || member.roleIds.some((r) => tracker.roleIds.includes(r));
  };
}

/** Convex gave up retrying a mutation because other writes kept changing what it read. */
function isWriteConflict(error: unknown) {
  return error instanceof Error && /changed while this mutation was being run/i.test(error.message);
}

function describe(error: unknown) {
  if (error instanceof DiscordApiError) {
    if (error.status === 403) return "Otto is missing permission to read message history.";
    return `Discord returned an error (${error.status}).`;
  }
  return "Something went wrong while reading messages.";
}
