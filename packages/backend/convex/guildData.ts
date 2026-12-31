/**
 * Removing Otto from a server, and deleting a server's data.
 *
 * Deleting is a soft delete: the server's trackers, live alerts, past counting
 * jobs and audit log move under an archive key, so every query that looks up
 * the real guild id stops seeing them, and the server starts fresh. They're
 * erased for good after RESTORE_DAYS unless a manager restores them.
 *
 * Otto leaving a server is the other way data goes: 30 days after it leaves,
 * everything the server has is erased (purgeLeft), unless Otto is added back
 * first, which starts the 30 days over. Both erase through `eraseKey`.
 *
 * Tracker counts (events and totals) hang off tracker ids, not the guild id,
 * so they follow their trackers without being touched. Reaction counts
 * (emojiTotals) move with the history, and so do ratings on Otto's replies
 * (ratedReplies, with their voters). The anonymous daily rating counts
 * (ratingDaily) have no server on them, so they stay. Not-useful AI answers
 * Otto kept for review (keptAnswers) are deleted at once when a server's data
 * is deleted, not archived. Messages members saved
 * with 🔖 are theirs, not the server's, so they stay.
 */
import { v } from "convex/values";
import { internal } from "./_generated/api";
import type { Doc, Id } from "./_generated/dataModel";
import { internalMutation, type MutationCtx } from "./_generated/server";
import { DEFAULT_TIMEZONE, markLeft, seedGuild } from "./guilds";
import { audit } from "./lib/audit";
import { eraseGuildNotices } from "./lib/noticeCenter";
import { DiscordApiError, discordRequest } from "./lib/discord";
import { releaseSource } from "./lib/streams";
import { deleteReply } from "./replies";
import { leaderboardVisibility } from "./lib/visibility";
import { type Actor, fail, managerAction, managerMutation, managerQuery } from "./lib/functions";
import { deleteKept } from "./lib/keptStore";
import { matchupsFor } from "./lib/matchups";

export const RESTORE_DAYS = 30;
/** How long after Otto leaves a server its data is erased. Re-adding Otto in that time starts over. */
export const PURGE_AFTER_LEAVING_DAYS = 30;
const DAY_MS = 24 * 60 * 60 * 1000;
const BATCH = 200;
/** Servers the daily job looks at per run. */
const LEFT_PAGE = 20;

function requireAdmin(actor: Actor) {
  if (!actor.isAdmin) {
    fail("FORBIDDEN", "Only the server owner and members with Administrator or Manage Server can do this.");
  }
}

async function guildRow(ctx: MutationCtx, guildId: string) {
  return await ctx.db
    .query("guilds")
    .withIndex("by_guildId", (q) => q.eq("guildId", guildId))
    .unique();
}

/** Delete a live alert and, if nobody else follows that streamer, its source. */
async function deleteSubscription(ctx: MutationCtx, sub: Doc<"streamSubscriptions">) {
  await ctx.db.delete(sub._id);
  const remaining = await ctx.db
    .query("streamSubscriptions")
    .withIndex("by_source", (q) => q.eq("sourceId", sub.sourceId))
    .first();
  const source = remaining ? null : await ctx.db.get(sub.sourceId);
  if (source) await releaseSource(ctx, source);
}

/** Delete a tracker now; its counts are erased in the background. */
async function deleteTracker(ctx: MutationCtx, trackerId: Id<"trackers">) {
  await ctx.db.delete(trackerId);
  await ctx.scheduler.runAfter(0, internal.trackers.purge, { trackerId });
}

async function conversationsOf(ctx: MutationCtx, guildId: string) {
  return await ctx.db
    .query("agentConversations")
    .withIndex("by_guild_created", (q) => q.eq("guildId", guildId))
    .collect();
}

async function repliesOf(ctx: MutationCtx, guildId: string) {
  return await ctx.db
    .query("savedReplies")
    .withIndex("by_guild", (q) => q.eq("guildId", guildId))
    .collect();
}

async function schedulesOf(ctx: MutationCtx, guildId: string) {
  return await ctx.db
    .query("summarySchedules")
    .withIndex("by_guild", (q) => q.eq("guildId", guildId))
    .collect();
}

/**
 * Delete up to BATCH of a key's rated replies, each with its votes. Returns
 * the replies, so the caller knows whether there are more.
 */
async function deleteRatings(ctx: MutationCtx, key: string) {
  const rated = await ctx.db
    .query("ratedReplies")
    .withIndex("by_guild", (q) => q.eq("guildId", key))
    .take(BATCH);
  for (const reply of rated) {
    const votes = await ctx.db
      .query("replyVotes")
      .withIndex("by_message_user", (q) => q.eq("messageId", reply.messageId))
      .collect();
    for (const row of votes) await ctx.db.delete(row._id);
    await ctx.db.delete(reply._id);
  }
  return rated;
}

/**
 * Move trackers and alerts from one key to another right away (a server has
 * a handful), and the long tables (audit log, counting jobs) in batches.
 */
async function moveData(ctx: MutationCtx, from: string, to: string) {
  // History written from here on (like the "Deleted server data" entry) stays put.
  const before = Date.now();
  const trackers = await ctx.db
    .query("trackers")
    .withIndex("by_guild", (q) => q.eq("guildId", from))
    .collect();
  for (const row of trackers) await ctx.db.patch(row._id, { guildId: to });
  const subs = await ctx.db
    .query("streamSubscriptions")
    .withIndex("by_guild", (q) => q.eq("guildId", from))
    .collect();
  for (const row of subs) await ctx.db.patch(row._id, { guildId: to });
  for (const row of await matchupsFor(ctx, from)) await ctx.db.patch(row._id, { guildId: to });
  for (const row of await schedulesOf(ctx, from)) await ctx.db.patch(row._id, { guildId: to });
  for (const row of await repliesOf(ctx, from)) await ctx.db.patch(row._id, { guildId: to });
  await ctx.scheduler.runAfter(0, internal.guildData.moveHistory, { from, to, before });
}

export const moveHistory = internalMutation({
  args: { from: v.string(), to: v.string(), before: v.number() },
  handler: async (ctx, { from, to, before }) => {
    const audits = await ctx.db
      .query("auditLog")
      .withIndex("by_guild", (q) => q.eq("guildId", from).lt("at", before))
      .take(BATCH);
    for (const row of audits) await ctx.db.patch(row._id, { guildId: to });
    const jobs = await ctx.db
      .query("backfills")
      .withIndex("by_guild", (q) => q.eq("guildId", from).lt("startedAt", before))
      .take(BATCH);
    for (const row of jobs) await ctx.db.patch(row._id, { guildId: to });
    // Counts only, with no timestamp, so all of them move. On a restore the
    // server has counted since the delete, so matching rows are added together.
    const reactions = await ctx.db
      .query("emojiTotals")
      .withIndex("by_board", (q) => q.eq("guildId", from))
      .take(BATCH);
    for (const row of reactions) {
      const existing = await ctx.db
        .query("emojiTotals")
        .withIndex("by_emoji", (q) =>
          q.eq("guildId", to).eq("period", row.period).eq("bucket", row.bucket).eq("emoji", row.emoji),
        )
        .first();
      if (existing) {
        await ctx.db.patch(existing._id, { count: existing.count + row.count });
        await ctx.db.delete(row._id);
      } else {
        await ctx.db.patch(row._id, { guildId: to });
      }
    }
    // Kept Not-useful answers aren't archived or restored: they're deleted with the server's data.
    const kept = await ctx.db
      .query("keptAnswers")
      .withIndex("by_guild", (q) => q.eq("guildId", from).lt("keptAt", before))
      .take(BATCH);
    for (const row of kept) await deleteKept(ctx, row);
    // Votes hang off the message id, so they follow their reply.
    const rated = await ctx.db
      .query("ratedReplies")
      .withIndex("by_guild", (q) => q.eq("guildId", from).lt("postedAt", before))
      .take(BATCH);
    for (const row of rated) await ctx.db.patch(row._id, { guildId: to });
    if ([audits, jobs, reactions, rated, kept].some((rows) => rows.length === BATCH)) {
      await ctx.scheduler.runAfter(0, internal.guildData.moveHistory, { from, to, before });
    }
  },
});

/**
 * Archive everything the server has and schedule it to be erased. The server
 * starts fresh with default settings and trackers, whether or not Otto stays.
 */
async function archiveGuild(ctx: MutationCtx, guild: Doc<"guilds">, actorId: string) {
  const now = Date.now();
  // Stop any running counting jobs first; they'd write to archived trackers.
  const running = await ctx.db
    .query("backfills")
    .withIndex("by_guild", (q) => q.eq("guildId", guild.guildId))
    .order("desc")
    .take(50);
  for (const job of running) {
    if (job.status === "running") {
      await ctx.db.patch(job._id, { status: "cancelled", finishedAt: now, updatedAt: now });
      await ctx.scheduler.runAfter(0, internal.backfill.dropChannels, { backfillId: job._id });
    }
  }

  const archiveKey = `archived:${guild.guildId}:${now}`;
  const purgeAt = now + RESTORE_DAYS * DAY_MS;
  const deletionId = await ctx.db.insert("guildDeletions", {
    guildId: guild.guildId,
    archiveKey,
    requestedBy: actorId,
    requestedAt: now,
    purgeAt,
    status: "pending",
    settings: {
      timezone: guild.timezone,
      weekStart: guild.weekStart,
      managerRoleIds: guild.managerRoleIds,
      leaderboardVisibility: leaderboardVisibility(guild),
      aiFeatures: guild.aiFeatures,
      summaries: guild.summaries,
      personalActions: guild.personalActions,
      aiAnswers: guild.aiAnswers,
      aiAnswersUseReplies: guild.aiAnswersUseReplies,
      ratingReactions: guild.ratingReactions,
      feedbackWriteUps: guild.feedbackWriteUps,
      personality: guild.personality,
      darkHumor: guild.darkHumor,
      personalityNotes: guild.personalityNotes,
      liveAlertChannelId: guild.liveAlertChannelId,
      noticesChannelId: guild.noticesChannelId,
    },
  });
  await moveData(ctx, guild.guildId, archiveKey);
  await ctx.scheduler.runAt(purgeAt, internal.guildData.purge, { deletionId });

  await ctx.db.patch(guild._id, {
    timezone: DEFAULT_TIMEZONE,
    weekStart: "monday",
    managerRoleIds: [],
    leaderboardVisibility: "public",
    publicLeaderboard: undefined,
    aiFeatures: undefined,
    summaries: undefined,
    personalActions: undefined,
    aiAnswers: undefined,
    aiAnswersUseReplies: undefined,
    ratingReactions: undefined,
    feedbackWriteUps: undefined,
    personality: undefined,
    darkHumor: undefined,
    personalityNotes: undefined,
    liveAlertChannelId: undefined,
    noticesChannelId: undefined,
  });
  await seedGuild(ctx, guild.guildId);
  return { purgeAt };
}

// ------------------------------------------------------------ dashboard

/** The most recent deletion that can still be restored, if any. */
export const pendingDeletion = managerQuery({
  args: {},
  handler: async (ctx, { guildId }) => {
    const recent = await ctx.db
      .query("guildDeletions")
      .withIndex("by_guild", (q) => q.eq("guildId", guildId))
      .order("desc")
      .take(10);
    const latest = recent.find((d) => d.status === "pending" && d.purgeAt > Date.now());
    if (!latest) return null;
    const trackers = await ctx.db
      .query("trackers")
      .withIndex("by_guild", (q) => q.eq("guildId", latest.archiveKey))
      .collect();
    const alerts = await ctx.db
      .query("streamSubscriptions")
      .withIndex("by_guild", (q) => q.eq("guildId", latest.archiveKey))
      .collect();
    return {
      _id: latest._id,
      requestedAt: latest.requestedAt,
      purgeAt: latest.purgeAt,
      trackers: trackers.map((t) => `${t.emojiDisplay} ${t.name}`),
      alertCount: alerts.length,
    };
  },
});

/** Delete the server's data but keep Otto in the server. */
export const deleteData = managerMutation({
  args: {},
  handler: async (ctx) => {
    requireAdmin(ctx.actor);
    const result = await archiveGuild(ctx, ctx.guild, ctx.actor.discordId);
    // Lands in the fresh log, so the next manager can see what happened.
    await audit(ctx, ctx.guild.guildId, ctx.actor, "guild.deleteData");
    return result;
  },
});

/**
 * Bring back archived data. Trackers and alerts set up since the deletion are
 * replaced; audit entries from both are kept.
 */
export const restoreData = managerMutation({
  args: { deletionId: v.id("guildDeletions") },
  handler: async (ctx, { guildId, deletionId }) => {
    requireAdmin(ctx.actor);
    const deletion = await ctx.db.get(deletionId);
    if (!deletion || deletion.guildId !== guildId || deletion.status !== "pending" || deletion.purgeAt <= Date.now()) {
      fail("NOT_FOUND", "That data was already restored or erased.");
    }

    for (const tracker of await ctx.db
      .query("trackers")
      .withIndex("by_guild", (q) => q.eq("guildId", guildId))
      .collect()) {
      await deleteTracker(ctx, tracker._id);
    }
    for (const sub of await ctx.db
      .query("streamSubscriptions")
      .withIndex("by_guild", (q) => q.eq("guildId", guildId))
      .collect()) {
      await deleteSubscription(ctx, sub);
    }
    for (const row of await matchupsFor(ctx, guildId)) await ctx.db.delete(row._id);
    for (const row of await schedulesOf(ctx, guildId)) await ctx.db.delete(row._id);
    for (const row of await repliesOf(ctx, guildId)) await deleteReply(ctx, row);

    await moveData(ctx, deletion.archiveKey, guildId);
    // Totals were counted with these settings, so they come back together.
    const {
      timezone,
      weekStart,
      managerRoleIds,
      aiFeatures,
      summaries,
      personalActions,
      aiAnswers,
      aiAnswersUseReplies,
      ratingReactions,
      feedbackWriteUps,
      personality,
      darkHumor,
      personalityNotes,
      liveAlertChannelId,
      noticesChannelId,
    } = deletion.settings;
    await ctx.db.patch(ctx.guild._id, {
      timezone,
      weekStart,
      managerRoleIds,
      aiFeatures,
      summaries,
      personalActions,
      aiAnswers,
      aiAnswersUseReplies,
      ratingReactions,
      feedbackWriteUps,
      personality,
      darkHumor,
      personalityNotes,
      liveAlertChannelId,
      noticesChannelId,
      leaderboardVisibility: leaderboardVisibility(deletion.settings),
      publicLeaderboard: undefined,
    });
    await ctx.db.patch(deletionId, { status: "restored" });
    await audit(ctx, guildId, ctx.actor, "guild.restoreData");
  },
});

/** Make Otto leave the server, optionally deleting its data too. */
export const removeOtto = managerAction({
  args: { deleteData: v.boolean() },
  handler: async (ctx, { guildId, deleteData }) => {
    requireAdmin(ctx.actor);
    try {
      await discordRequest(`/users/@me/guilds/${guildId}`, { method: "DELETE" });
    } catch (error) {
      // 404: Otto is already gone. Anything else is a real failure.
      if (!(error instanceof DiscordApiError && error.status === 404)) throw error;
    }
    await ctx.runMutation(internal.guildData.afterRemove, {
      guildId,
      actorId: ctx.actor.discordId,
      source: ctx.actor.source,
      deleteData,
    });
  },
});

export const afterRemove = internalMutation({
  args: {
    guildId: v.string(),
    actorId: v.string(),
    source: v.union(v.literal("discord"), v.literal("dashboard")),
    deleteData: v.boolean(),
  },
  handler: async (ctx, { guildId, actorId, source, deleteData }) => {
    const guild = await guildRow(ctx, guildId);
    if (!guild) return;
    await markLeft(ctx, guild);
    // Stays in the server's fresh log, so whoever re-adds Otto can see it.
    await audit(ctx, guildId, { discordId: actorId, source }, deleteData ? "guild.removeAndDelete" : "guild.remove");
    if (deleteData) await archiveGuild(ctx, guild, actorId);
  },
});

// -------------------------------------------------------------- cleanup

/**
 * Every table with a `guildId` on it, and what happens to its rows when a
 * server's data is erased for good. `guildData.test.ts` fails if a table with
 * a guild id isn't listed here, so a new one has to be decided on.
 *
 * "erased" rows go with the server. Rows a member made for themselves, or
 * that belong to Otto's staff or developer, stay: `kept` says why.
 */
export const GUILD_TABLES: Record<string, "erased" | { kept: string }> = {
  guilds: "erased",
  guildDeletions: "erased",
  agentConversations: "erased",
  savedReplies: "erased",
  aiAnswerUsage: "erased",
  permissionCache: "erased",
  auditLog: "erased",
  trackers: "erased",
  // The six below go with their tracker (trackers.purge).
  trackerEvents: "erased",
  trackerTotals: "erased",
  trackerReactorTotals: "erased",
  trackerEmojiTotals: "erased",
  trackerSoundTotals: "erased",
  trackerSoundPlayers: "erased",
  backfills: "erased",
  matchups: "erased",
  streamSubscriptions: "erased",
  summaryUsage: "erased",
  summarySchedules: "erased",
  aiHelperUsage: "erased",
  reminders: "erased",
  emojiTotals: "erased",
  soundboardSounds: "erased",
  postFailures: "erased",
  noticeState: "erased",
  notifications: "erased",
  ratedReplies: "erased",
  keptAnswers: "erased",
  savedMessages: { kept: "Messages a member saved with 🔖 are theirs, copied when they saved." },
  feedback: { kept: "Sent to Otto's developer, text cleared once filed, deleted after 90 days (feedback.prune)." },
  limitOverrides: { kept: "Staff's limit for a server, part of staff data." },
  aiCalls: { kept: "Cost records with no text, deleted after 90 days (aiUsage.prune)." },
};

/**
 * Erase everything stored under one key, a batch at a time: a server's id, or
 * the archive key its data was moved to. Returns true when there may be more
 * (a table filled its batch), so the caller runs it again. This is the one
 * place that knows every per-server table (see GUILD_TABLES).
 */
async function eraseKey(ctx: MutationCtx, key: string): Promise<boolean> {
  let more = false;
  const take = <T>(rows: T[]) => {
    if (rows.length === BATCH) more = true;
    return rows;
  };

  for (const row of take(
    await ctx.db
      .query("trackers")
      .withIndex("by_guild", (q) => q.eq("guildId", key))
      .take(BATCH),
  )) {
    await deleteTracker(ctx, row._id);
  }
  for (const row of take(
    await ctx.db
      .query("matchups")
      .withIndex("by_guild", (q) => q.eq("guildId", key))
      .take(BATCH),
  )) {
    await ctx.db.delete(row._id);
  }
  for (const row of take(
    await ctx.db
      .query("streamSubscriptions")
      .withIndex("by_guild", (q) => q.eq("guildId", key))
      .take(BATCH),
  )) {
    await deleteSubscription(ctx, row);
  }
  for (const row of take(
    await ctx.db
      .query("summarySchedules")
      .withIndex("by_guild", (q) => q.eq("guildId", key))
      .take(BATCH),
  )) {
    await ctx.db.delete(row._id);
  }
  for (const row of take(
    await ctx.db
      .query("savedReplies")
      .withIndex("by_guild", (q) => q.eq("guildId", key))
      .take(BATCH),
  )) {
    await deleteReply(ctx, row);
  }
  for (const row of take(
    await ctx.db
      .query("agentConversations")
      .withIndex("by_guild_created", (q) => q.eq("guildId", key))
      .take(BATCH),
  )) {
    await ctx.db.delete(row._id);
  }
  for (const row of take(
    await ctx.db
      .query("auditLog")
      .withIndex("by_guild", (q) => q.eq("guildId", key))
      .take(BATCH),
  )) {
    await ctx.db.delete(row._id);
  }
  for (const row of take(
    await ctx.db
      .query("backfills")
      .withIndex("by_guild", (q) => q.eq("guildId", key))
      .take(BATCH),
  )) {
    await ctx.db.delete(row._id);
    // Usually gone already: a job's channel list is deleted when it ends.
    await ctx.scheduler.runAfter(0, internal.backfill.dropChannels, { backfillId: row._id });
  }
  for (const row of take(
    await ctx.db
      .query("emojiTotals")
      .withIndex("by_board", (q) => q.eq("guildId", key))
      .take(BATCH),
  )) {
    await ctx.db.delete(row._id);
  }
  for (const row of take(
    await ctx.db
      .query("soundboardSounds")
      .withIndex("by_guild_sound", (q) => q.eq("guildId", key))
      .take(BATCH),
  )) {
    await ctx.db.delete(row._id);
  }
  take(await deleteRatings(ctx, key));
  for (const row of take(
    await ctx.db
      .query("keptAnswers")
      .withIndex("by_guild", (q) => q.eq("guildId", key))
      .take(BATCH),
  )) {
    await deleteKept(ctx, row);
  }

  // Only a server's own key has these: they stay put when its data is archived.
  for (const row of take(
    await ctx.db
      .query("reminders")
      .withIndex("by_guild", (q) => q.eq("guildId", key))
      .take(BATCH),
  )) {
    if (row.scheduledId) await ctx.scheduler.cancel(row.scheduledId);
    await ctx.db.delete(row._id);
  }
  for (const row of take(
    await ctx.db
      .query("permissionCache")
      .withIndex("by_guild_user", (q) => q.eq("guildId", key))
      .take(BATCH),
  )) {
    await ctx.db.delete(row._id);
  }
  for (const row of take(
    await ctx.db
      .query("postFailures")
      .withIndex("by_guild_feature_channel", (q) => q.eq("guildId", key))
      .take(BATCH),
  )) {
    await ctx.db.delete(row._id);
  }
  for (const row of take(
    await ctx.db
      .query("aiAnswerUsage")
      .withIndex("by_guild_at", (q) => q.eq("guildId", key))
      .take(BATCH),
  )) {
    await ctx.db.delete(row._id);
  }
  for (const row of take(
    await ctx.db
      .query("summaryUsage")
      .withIndex("by_guild_at", (q) => q.eq("guildId", key))
      .take(BATCH),
  )) {
    await ctx.db.delete(row._id);
  }
  for (const row of take(
    await ctx.db
      .query("aiHelperUsage")
      .withIndex("by_guild_at", (q) => q.eq("guildId", key))
      .take(BATCH),
  )) {
    await ctx.db.delete(row._id);
  }
  if (await eraseGuildNotices(ctx, key)) more = true;
  return more;
}

/**
 * Erase a server Otto has left: its data, any archives still waiting to be
 * erased, its deletion records, and then the server's row. Returns true when
 * there's more to do. Never touches a server Otto is in.
 */
async function eraseGuild(ctx: MutationCtx, guild: Doc<"guilds">): Promise<boolean> {
  if (guild.active) return false;
  const deletions = await ctx.db
    .query("guildDeletions")
    .withIndex("by_guild", (q) => q.eq("guildId", guild.guildId))
    .collect();
  let more = await eraseKey(ctx, guild.guildId);
  for (const deletion of deletions) {
    if (deletion.status === "pending") more = (await eraseKey(ctx, deletion.archiveKey)) || more;
  }
  if (more) return true;
  for (const deletion of deletions) await ctx.db.delete(deletion._id);
  await ctx.db.delete(guild._id);
  return false;
}

/** Erase an archive for good, in batches. Does nothing if it was restored. */
export const purge = internalMutation({
  args: { deletionId: v.id("guildDeletions") },
  handler: async (ctx, { deletionId }) => {
    const deletion = await ctx.db.get(deletionId);
    if (!deletion || deletion.status !== "pending") return;
    if (await eraseKey(ctx, deletion.archiveKey)) {
      await ctx.scheduler.runAfter(0, internal.guildData.purge, { deletionId });
      return;
    }
    // What's left under the server's own id goes 30 days after Otto leaves
    // (purgeLeft), not 30 days after this delete.
    await ctx.db.patch(deletionId, { status: "purged" });
  },
});

/**
 * Daily: erase the data of servers Otto left PURGE_AFTER_LEAVING_DAYS ago.
 * Walks the servers Otto isn't in (oldest first, in pages) and hands each due
 * one to `purgeGuild`. A server Otto left before `leftAt` existed gets its
 * 30 days from the first time this sees it; nothing is erased on that pass.
 */
export const purgeLeft = internalMutation({
  args: { cursor: v.optional(v.union(v.string(), v.null())) },
  handler: async (ctx, { cursor }) => {
    const now = Date.now();
    const cutoff = now - PURGE_AFTER_LEAVING_DAYS * DAY_MS;
    // No `leftAt` sorts first, then oldest to newest.
    const page = await ctx.db
      .query("guilds")
      .withIndex("by_active_left", (q) => q.eq("active", false))
      .paginate({ cursor: cursor ?? null, numItems: LEFT_PAGE });
    let reachedRecent = false;
    for (const guild of page.page) {
      if (guild.leftAt === undefined) {
        await ctx.db.patch(guild._id, { leftAt: now });
      } else if (guild.leftAt <= cutoff) {
        await ctx.scheduler.runAfter(0, internal.guildData.purgeGuild, { guildId: guild.guildId });
      } else {
        reachedRecent = true;
        break;
      }
    }
    if (!page.isDone && !reachedRecent) {
      await ctx.scheduler.runAfter(0, internal.guildData.purgeLeft, { cursor: page.continueCursor });
    }
  },
});

/**
 * Erase one server Otto left, in batches. Checked again every time it runs:
 * if Otto is back, or left again more recently, nothing is erased.
 */
export const purgeGuild = internalMutation({
  args: { guildId: v.string() },
  handler: async (ctx, { guildId }) => {
    const guild = await guildRow(ctx, guildId);
    if (!guild || guild.active) return;
    if (guild.leftAt === undefined || guild.leftAt > Date.now() - PURGE_AFTER_LEAVING_DAYS * DAY_MS) return;
    if (await eraseGuild(ctx, guild)) {
      await ctx.scheduler.runAfter(0, internal.guildData.purgeGuild, { guildId });
    }
  },
});
