/**
 * Count past messages: reads a server's message history one page at a time and
 * counts reactions or phrases that happened before the tracker existed (or
 * while the bot was offline).
 *
 * Each step is a scheduled action that fetches one page of one channel, then a
 * mutation records what it found and schedules the next step. Progress lives
 * in the `backfills` row, so the dashboard shows it live. Events are deduped
 * the same way live ones are, so running it again never counts anything twice.
 */
import { v } from "convex/values";
import { internal } from "./_generated/api";
import type { Doc, Id } from "./_generated/dataModel";
import { internalAction, internalMutation, internalQuery } from "./_generated/server";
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
} from "./lib/discord";
import { countsInChannel } from "./lib/channels";
import { emojiKey } from "./lib/emoji";
import { optionalEnv } from "./lib/env";
import { fail, managerMutation, managerQuery } from "./lib/functions";
import { bucketsFor, type Bucket } from "./lib/periods";
import { phraseRegex } from "./lib/phrase";
import { adjustTotals, trackerEmojis, trackerKind, trackerPhrases, upsertProfile, vProfile } from "./trackers";

const DAY = 24 * 60 * 60 * 1000;
const RANGES = { "30d": 30 * DAY, "90d": 90 * DAY, "1y": 365 * DAY } as const;
/** A running job that hasn't made progress in this long has died (deploy, crash). */
const STALL_MS = 15 * 60 * 1000;
/**
 * Events per mutation. Small enough to stay well under Convex's write limits
 * and to finish quickly, since live counting writes the same leaderboard rows
 * (see `record`).
 */
const CHUNK = 50;
/** Wait this long before redoing a page whose counts couldn't be saved. */
const CONFLICT_RETRY_MS = 5_000;
/** Pages of archived threads to list per channel (100 each). */
const MAX_THREAD_PAGES = 20;

export const vRange = v.union(v.literal("30d"), v.literal("90d"), v.literal("1y"), v.literal("all"));
const RANGE_LABELS = { "30d": "last 30 days", "90d": "last 90 days", "1y": "last year", all: "all time" } as const;

/** When the job finishes: DM whoever started it (default), post in a channel, or say nothing. */
export const vNotify = v.union(v.literal("dm"), v.literal("channel"), v.literal("off"));

function publicBackfill(job: Doc<"backfills">) {
  const stalled = job.status === "running" && Date.now() - job.updatedAt > STALL_MS;
  return {
    _id: job._id,
    trackerId: job.trackerId,
    status: stalled ? ("failed" as const) : job.status,
    since: job.since,
    channelCount: job.channels.length,
    channelIndex: job.channelIndex,
    currentChannel: job.channels[job.channelIndex]?.name,
    scanned: job.scanned,
    counted: job.counted,
    skipped: job.skipped,
    error: stalled ? "Stopped making progress." : job.error,
    startedAt: job.startedAt,
    finishedAt: job.finishedAt,
    alert: job.alert?.type,
    alertError: job.alertError,
  };
}

export type PublicBackfill = ReturnType<typeof publicBackfill>;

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
    if (!tracker || tracker.guildId !== guildId) fail("NOT_FOUND", "That tracker doesn't exist.");
    if (!tracker.enabled) fail("INVALID", "Turn the tracker on first.");
    if (notify === "channel" && !notifyChannelId) fail("INVALID", "Pick a channel for the alert.");

    const recent = await ctx.db
      .query("backfills")
      .withIndex("by_guild", (q) => q.eq("guildId", guildId))
      .order("desc")
      .take(20);
    for (const job of recent) {
      if (job.status !== "running") continue;
      if (Date.now() - job.updatedAt > STALL_MS) {
        await ctx.db.patch(job._id, {
          status: "failed",
          error: "Stopped making progress.",
          finishedAt: Date.now(),
        });
        continue;
      }
      // One at a time per server keeps us well inside Discord's rate limits.
      const other = job.trackerId === trackerId ? "this tracker" : "another tracker";
      fail("BUSY", `Already counting past messages for ${other}. Wait for it to finish or cancel it.`);
    }

    const now = Date.now();
    const id = await ctx.db.insert("backfills", {
      guildId,
      trackerId,
      status: "running",
      since: range === "all" ? undefined : now - RANGES[range],
      channels: [],
      channelIndex: 0,
      scanned: 0,
      counted: 0,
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
    await ctx.db.patch(backfillId, { status: "cancelled", finishedAt: Date.now(), updatedAt: Date.now() });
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

// ------------------------------------------------------------- internals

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
    return { job, tracker, managerRoleIds: guild.managerRoleIds };
  },
});

export const setChannels = internalMutation({
  args: {
    backfillId: v.id("backfills"),
    channels: v.array(v.object({ id: v.string(), name: v.string() })),
    /** Channels in the filter that Otto can't read. */
    skipped: v.array(v.string()),
  },
  handler: async (ctx, { backfillId, channels, skipped }) => {
    const job = await ctx.db.get(backfillId);
    if (!job || job.status !== "running") return;
    await ctx.db.patch(backfillId, { channels, skipped, updatedAt: Date.now() });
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
    const now = Date.now();
    await ctx.db.patch(backfillId, { status, error, finishedAt: now, updatedAt: now });
    if (job.alert) {
      await ctx.scheduler.runAfter(0, internal.backfill.sendAlert, { backfillId });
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
  /** Reaction trackers: which of the tracker's emoji they reacted with. */
  emojis: v.optional(v.array(v.string())),
});

/** Record found events. Returns how many were new, or null if the job was cancelled. */
export const record = internalMutation({
  args: {
    backfillId: v.id("backfills"),
    events: v.array(vEvent),
    profiles: v.array(vProfile),
  },
  handler: async (ctx, { backfillId, events, profiles }) => {
    const job = await ctx.db.get(backfillId);
    if (!job || job.status !== "running") return null;
    const tracker = await ctx.db.get(job.trackerId);
    const guild = await ctx.db
      .query("guilds")
      .withIndex("by_guildId", (q) => q.eq("guildId", job.guildId))
      .unique();
    if (!tracker || !guild) return null;

    let added = 0;
    // Add up each leaderboard row's change first, then write each row once.
    // Live counting touches the same rows (an active member's all-time total),
    // so fewer, quicker writes mean fewer write conflicts with it.
    const deltas = new Map<string, { userId: string; bucket: Bucket; count: number }>();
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
          if (merged.length > have.length) await ctx.db.patch(duplicate._id, { emojis: merged });
        }
        continue;
      }
      const buckets = bucketsFor(event.at, guild.timezone, guild.weekStart);
      await ctx.db.insert("trackerEvents", {
        guildId: job.guildId,
        trackerId: tracker._id,
        ...event,
        buckets,
      });
      for (const bucket of buckets) {
        const key = `${event.targetId}|${bucket.period}|${bucket.bucket}`;
        const row = deltas.get(key) ?? { userId: event.targetId, bucket, count: 0 };
        row.count++;
        deltas.set(key, row);
      }
      added++;
    }
    for (const { userId, bucket, count } of deltas.values()) {
      await adjustTotals(ctx, job.guildId, tracker._id, userId, [bucket], count);
    }
    // Only fill in people we haven't seen: the bot's live profiles have server nicknames.
    for (const profile of profiles) await upsertProfile(ctx, profile, { overwrite: false });
    await ctx.db.patch(backfillId, { counted: job.counted + added, updatedAt: Date.now() });
    return added;
  },
});

/** Move the cursor after a page and schedule the next step. */
export const advance = internalMutation({
  args: {
    backfillId: v.id("backfills"),
    scanned: v.number(),
    /** Next page of this channel, or null when the channel is done. */
    before: v.union(v.string(), v.null()),
    skipChannel: v.optional(v.string()),
    /** Retry the same page after this long (rate limited). */
    retryInMs: v.optional(v.number()),
  },
  handler: async (ctx, { backfillId, scanned, before, skipChannel, retryInMs }) => {
    const job = await ctx.db.get(backfillId);
    if (!job || job.status !== "running") return;
    if (retryInMs !== undefined) {
      await ctx.db.patch(backfillId, { updatedAt: Date.now() });
      await ctx.scheduler.runAfter(retryInMs, internal.backfill.step, { backfillId });
      return;
    }
    const channelDone = before === null;
    await ctx.db.patch(backfillId, {
      scanned: job.scanned + scanned,
      channelIndex: channelDone ? job.channelIndex + 1 : job.channelIndex,
      before: channelDone ? undefined : before,
      skipped: skipChannel ? [...job.skipped, skipChannel] : job.skipped,
      updatedAt: Date.now(),
    });
    await ctx.scheduler.runAfter(0, internal.backfill.step, { backfillId });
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

      await ctx.runMutation(internal.backfill.setChannels, { backfillId, channels, skipped });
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

/** Scan one page (up to 100 messages) of the current channel. */
export const step = internalAction({
  args: { backfillId: v.id("backfills") },
  handler: async (ctx, { backfillId }) => {
    const data = await ctx.runQuery(internal.backfill.context, { backfillId });
    if (!data) return;
    const { job, tracker } = data;
    const channel = job.channels[job.channelIndex];
    if (!channel) {
      await ctx.runMutation(internal.backfill.finish, { backfillId, status: "done" });
      return;
    }

    try {
      let messages: ApiMessage[];
      try {
        messages = await discordRequest<ApiMessage[]>(
          `/channels/${channel.id}/messages?limit=100${job.before ? `&before=${job.before}` : ""}`,
        );
      } catch (error) {
        // No access to this channel: note it and move on.
        if (error instanceof DiscordApiError && (error.status === 403 || error.status === 404)) {
          await ctx.runMutation(internal.backfill.advance, {
            backfillId,
            scanned: 0,
            before: null,
            skipChannel: channel.name,
          });
          return;
        }
        throw error;
      }

      // Newest first. Stop at the start of the range.
      const inRange = messages.filter((m) => job.since === undefined || Date.parse(m.timestamp) >= job.since);
      const reachedEnd = messages.length < 100 || inRange.length < messages.length;
      const counted = inRange.filter(
        (m) => COUNTED_TYPES.has(m.type) && !m.author.bot && !m.webhook_id,
      );

      const events: (typeof vEvent.type)[] = [];
      const profiles = new Map<string, typeof vProfile.type>();

      if (trackerKind(tracker) === "phrase") {
        const patterns = trackerPhrases(tracker).map((p) => phraseRegex(p, tracker.matchCase ?? false));
        for (const m of counted) {
          if (!patterns.some((pattern) => pattern.test(m.content))) continue;
          events.push({
            messageId: m.id,
            channelId: channel.id,
            reactorId: m.author.id,
            targetId: m.author.id,
            at: Date.parse(m.timestamp),
          });
          profiles.set(m.author.id, profileOf(m.author));
        }
      } else {
        const access = await accessChecker(job.guildId, tracker, data.managerRoleIds);
        const keys = new Set(trackerEmojis(tracker).map((e) => e.emoji));
        for (const m of counted) {
          // Skin tones are separate reactions on Discord; they all count as one emoji here.
          // Someone using two of the tracker's emoji still counts once.
          const matching = (m.reactions ?? []).filter((r) => keys.has(emojiKey(r.emoji)));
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

      for (let i = 0; i < Math.max(events.length, 1); i += CHUNK) {
        let added: number | null;
        try {
          added = await ctx.runMutation(internal.backfill.record, {
            backfillId,
            events: events.slice(i, i + CHUNK),
            profiles: i === 0 ? [...profiles.values()] : [],
          });
        } catch (error) {
          if (!isWriteConflict(error)) throw error;
          // Live counting kept writing the same rows. Redo this page shortly:
          // what was already saved is skipped, so nothing counts twice.
          await ctx.runMutation(internal.backfill.advance, {
            backfillId,
            scanned: 0,
            before: job.before ?? null,
            retryInMs: CONFLICT_RETRY_MS,
          });
          return;
        }
        if (added === null) return; // cancelled
      }
      await ctx.runMutation(internal.backfill.advance, {
        backfillId,
        scanned: inRange.length,
        before: reachedEnd ? null : messages[messages.length - 1].id,
      });
    } catch (error) {
      if (error instanceof DiscordApiError && error.status === 429) {
        // Still rate limited after retries: wait a bit and redo this page.
        await ctx.runMutation(internal.backfill.advance, {
          backfillId,
          scanned: 0,
          before: job.before ?? null,
          retryInMs: 30_000,
        });
        return;
      }
      await ctx.runMutation(internal.backfill.finish, {
        backfillId,
        status: "failed",
        error: describe(error),
      });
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
      console.error("Backfill alert failed", error);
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
    const skipped = job.skipped.length
      ? `\n-# Skipped ${channelList(job.skipped)} (Otto can't read them)`
      : "";
    return (
      `✅ Finished counting past messages for ${label} (${range}) in **${guildName}**.\n` +
      `Found ${found} across ${job.channels.length} channel${job.channels.length === 1 ? "" : "s"} in ${duration((job.finishedAt ?? Date.now()) - job.startedAt)}.` +
      skipped +
      link
    );
  }
  return (
    `⚠️ Counting past messages for ${label} (${range}) in **${guildName}** stopped: ${job.error ?? "something went wrong"}\n` +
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
