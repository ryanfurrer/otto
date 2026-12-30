/**
 * Scheduled summaries: summarize a channel daily or weekly, at an hour in the
 * server's timezone, and post the summary in one or more channels.
 *
 * A cron finds the ones that are due and starts a run for each. A run reads
 * everything since the last summary (up to the usual 500 messages), skips
 * quiet stretches (they roll into the next one), and posts. These don't count
 * toward the per-day limit for members; a server can have up to 10.
 */
import { ConvexError, v } from "convex/values";
import { internal } from "./_generated/api";
import type { Doc, Id } from "./_generated/dataModel";
import { type ActionCtx, internalMutation, internalQuery } from "./_generated/server";
import { aiSettings } from "./lib/aiFeatures";
import { internalAction, reportError } from "./lib/reportError";
import { audit } from "./lib/audit";
import { claudeConfigured } from "./lib/claude";
import { DiscordApiError, discordRequest, postMessage } from "./lib/discord";
import { failingChannels, notePostFailure, notePostSuccess } from "./lib/postFailures";
import { allowOttoText, FEATURE_NEEDS, listWords } from "./lib/postProblems";
import { fail, getGuild, managerAction, managerMutation, managerQuery } from "./lib/functions";
import { isOwner, limit, LIMITS } from "./lib/limits";
import { noteLimitReached } from "./lib/noticeCenter";
import { ratingButtonRow } from "./lib/ratings";
import { countUse } from "./lib/usage";
import { describeSchedule, firstWindow, nextRun, type Schedule } from "./lib/schedule";
import { summaryEmbed, summaryLinkRow } from "./lib/summaryEmbed";
import { vActorSource, vFrequency, vSummaryRun } from "./schema";
import { fetchRecent, readable, SUMMARY_LIMITS, summarizeMessages } from "./summaries";

export const SCHEDULE_LIMITS = {
  defaultMinMessages: 10,
  // Schedules per server, post channels and the "Run now" cooldown are in
  // lib/limits.ts, where staff can change them.
};

/** A run that hasn't finished in this long has died; another may start. */
const STALE_RUN_MS = 10 * 60 * 1000;
/** Text and announcement channels. */
const POSTABLE = new Set([0, 5]);

function publicSchedule(s: Doc<"summarySchedules">) {
  return {
    _id: s._id,
    channelId: s.channelId,
    postChannelIds: s.postChannelIds,
    frequency: s.frequency,
    hour: s.hour,
    weekday: s.weekday,
    minMessages: s.minMessages,
    enabled: s.enabled,
    nextRunAt: s.nextRunAt ?? null,
    running: !!s.runningSince && Date.now() - s.runningSince < STALE_RUN_MS,
    lastRun: s.lastRun ?? null,
  };
}

/** Where a schedule posts: its own channel unless others are picked. */
function targets(s: Pick<Doc<"summarySchedules">, "channelId" | "postChannelIds">) {
  return s.postChannelIds.length > 0 ? s.postChannelIds : [s.channelId];
}

function describe(s: Pick<Doc<"summarySchedules">, "channelId" | "postChannelIds"> & Schedule) {
  const posts = s.postChannelIds.length > 0 ? `, posts in ${s.postChannelIds.map((id) => `<#${id}>`).join(" ")}` : "";
  return `<#${s.channelId}>: ${describeSchedule(s)}${posts}`;
}

async function requireSchedule(
  ctx: { db: import("./_generated/server").QueryCtx["db"] },
  guildId: string,
  scheduleId: Id<"summarySchedules">,
) {
  const schedule = await ctx.db.get(scheduleId);
  if (!schedule || schedule.guildId !== guildId) fail("NOT_FOUND", "That scheduled summary doesn't exist anymore.");
  return schedule;
}

function summariesOff(): never {
  fail(
    "NOT_ENABLED",
    "AI summaries are off in this server. Turn them on in the dashboard's Settings first.",
  );
}

// ------------------------------------------------------------ dashboard + commands

export const list = managerQuery({
  args: {},
  handler: async (ctx, { guildId }) => {
    const rows = await ctx.db
      .query("summarySchedules")
      .withIndex("by_guild", (q) => q.eq("guildId", guildId))
      .collect();
    return {
      timezone: ctx.guild.timezone,
      summariesOn: aiSettings(ctx.guild).summaries,
      schedules: rows.sort((a, b) => a.createdAt - b.createdAt).map(publicSchedule),
    };
  },
});

const vScheduleFields = {
  /** The channel to summarize. */
  channelId: v.string(),
  /** Where to post. Empty = the summarized channel. */
  postChannelIds: v.array(v.string()),
  frequency: vFrequency,
  hour: v.number(),
  weekday: v.optional(v.number()),
  minMessages: v.optional(v.number()),
};

/**
 * Create a scheduled summary, or change one (`scheduleId`). Checks with
 * Discord that every channel is in this server and is a text channel.
 */
export const save = managerAction({
  args: { scheduleId: v.optional(v.id("summarySchedules")), ...vScheduleFields },
  handler: async (ctx, { guildId, scheduleId, ...fields }): Promise<{ scheduleId: Id<"summarySchedules"> }> => {
    let posts = [...new Set(fields.postChannelIds)];
    // Posting only in the summarized channel is the same as picking none.
    if (posts.length === 1 && posts[0] === fields.channelId) posts = [];
    // The server's own limit is checked when saving; this only keeps the Discord checks below bounded.
    if (posts.length > LIMITS.schedulePostChannels.max) {
      fail("LIMIT", `A summary can post in up to ${LIMITS.schedulePostChannels.max} channels.`);
    }
    for (const channelId of [fields.channelId, ...posts]) {
      if (!/^\d{17,20}$/.test(channelId)) fail("INVALID", "Pick a channel.");
    }
    await checkChannel(guildId, fields.channelId, "summarize", READ_NEEDS);
    for (const channelId of posts) {
      if (channelId !== fields.channelId) await checkChannel(guildId, channelId, "post in", FEATURE_NEEDS.summaries);
    }

    return await ctx.runMutation(internal.autoSummaries.upsert, {
      guildId,
      actorId: ctx.actor.discordId,
      actorSource: ctx.actor.source,
      scheduleId,
      ...fields,
      postChannelIds: posts,
    });
  },
});

/** What Otto needs in a channel to read its messages for a summary. */
const READ_NEEDS = ["View Channel", "Read Message History"];

async function checkChannel(guildId: string, channelId: string, use: string, needs: readonly string[]) {
  const channel = await discordRequest<{ guild_id?: string; type: number }>(`/channels/${channelId}`).catch(
    (error: unknown) => {
      if (error instanceof DiscordApiError && (error.status === 403 || error.status === 404)) {
        const mention = `<#${channelId}>`;
        fail("NO_ACCESS", `Otto can't see ${mention} to ${use} it. ${allowOttoText(needs, mention)}`);
      }
      throw error;
    },
  );
  if (channel.guild_id !== guildId) fail("NOT_FOUND", "That channel isn't in this server.");
  if (!POSTABLE.has(channel.type)) fail("INVALID", `Pick a text or announcement channel to ${use}.`);
}

export const upsert = internalMutation({
  args: {
    guildId: v.string(),
    actorId: v.string(),
    actorSource: vActorSource,
    scheduleId: v.optional(v.id("summarySchedules")),
    ...vScheduleFields,
  },
  handler: async (ctx, { guildId, actorId, actorSource, scheduleId, ...fields }) => {
    const guild = await getGuild(ctx, guildId);
    if (!guild?.active) fail("NOT_FOUND", "Otto isn't set up in this server.");
    if (!aiSettings(guild).summaries) summariesOff();

    const hour = fields.hour;
    if (!Number.isInteger(hour) || hour < 0 || hour > 23) fail("INVALID", "Pick an hour of the day.");
    const weekday = fields.frequency === "weekly" ? (fields.weekday ?? 1) : undefined;
    if (weekday !== undefined && (!Number.isInteger(weekday) || weekday < 0 || weekday > 6)) {
      fail("INVALID", "Pick a day of the week.");
    }
    const minMessages = fields.minMessages ?? SCHEDULE_LIMITS.defaultMinMessages;
    if (!Number.isInteger(minMessages) || minMessages < 1 || minMessages > SUMMARY_LIMITS.maxMessages) {
      fail("INVALID", `The minimum has to be 1-${SUMMARY_LIMITS.maxMessages} messages.`);
    }
    const owner = isOwner(actorId);
    const maxPosts = await limit(ctx, "schedulePostChannels", guildId);
    if (!owner && fields.postChannelIds.length > maxPosts) {
      fail("LIMIT", `A summary can post in up to ${maxPosts} ${maxPosts === 1 ? "channel" : "channels"}.`);
    }
    const schedule = { frequency: fields.frequency, hour, weekday };
    const row = { channelId: fields.channelId, postChannelIds: fields.postChannelIds, ...schedule, minMessages };
    const actor = { discordId: actorId, source: actorSource };

    if (scheduleId) {
      const existing = await requireSchedule(ctx, guildId, scheduleId);
      const timingChanged =
        existing.frequency !== schedule.frequency || existing.hour !== hour || existing.weekday !== weekday;
      await ctx.db.patch(scheduleId, {
        ...row,
        weekday,
        ...(timingChanged && existing.enabled ? { nextRunAt: nextRun(schedule, guild.timezone, Date.now()) } : {}),
        // A different channel starts fresh.
        ...(existing.channelId !== row.channelId ? { coveredUntil: undefined, lastRun: undefined } : {}),
      });
      await audit(ctx, guildId, actor, "summary.schedule.update", describe(row));
      return { scheduleId };
    }

    if (!owner) {
      const max = await limit(ctx, "schedulesPerServer", guildId);
      const count = (
        await ctx.db
          .query("summarySchedules")
          .withIndex("by_guild", (q) => q.eq("guildId", guildId))
          .take(max)
      ).length;
      if (count >= max) {
        fail("LIMIT", `A server can have up to ${max} scheduled summaries.`);
      }
      await noteLimitReached(ctx, guildId, "schedulesPerServer", max, count + 1);
    }
    const id = await ctx.db.insert("summarySchedules", {
      guildId,
      ...row,
      enabled: true,
      nextRunAt: nextRun(schedule, guild.timezone, Date.now()),
      createdAt: Date.now(),
    });
    await audit(ctx, guildId, actor, "summary.schedule.create", describe(row));
    return { scheduleId: id };
  },
});

export const setEnabled = managerMutation({
  args: { scheduleId: v.id("summarySchedules"), enabled: v.boolean() },
  handler: async (ctx, { guildId, scheduleId, enabled }) => {
    const schedule = await requireSchedule(ctx, guildId, scheduleId);
    if (schedule.enabled === enabled) return;
    if (enabled && !aiSettings(ctx.guild).summaries) summariesOff();
    await ctx.db.patch(scheduleId, {
      enabled,
      nextRunAt: enabled ? nextRun(schedule, ctx.guild.timezone, Date.now()) : undefined,
      // After a pause, start from a normal day or week instead of everything since.
      ...(enabled ? { coveredUntil: undefined } : {}),
    });
    await audit(ctx, guildId, ctx.actor, enabled ? "summary.schedule.resume" : "summary.schedule.pause", describe(schedule));
  },
});

export const remove = managerMutation({
  args: { scheduleId: v.id("summarySchedules") },
  handler: async (ctx, { guildId, scheduleId }) => {
    const schedule = await requireSchedule(ctx, guildId, scheduleId);
    await ctx.db.delete(scheduleId);
    await audit(ctx, guildId, ctx.actor, "summary.schedule.delete", describe(schedule));
  },
});

/** Summarize and post now, covering everything since the last one. The schedule carries on as before. */
export const runNow = managerMutation({
  args: { scheduleId: v.id("summarySchedules") },
  handler: async (ctx, { guildId, scheduleId }) => {
    const schedule = await requireSchedule(ctx, guildId, scheduleId);
    if (!aiSettings(ctx.guild).summaries) summariesOff();
    const now = Date.now();
    if (schedule.runningSince && now - schedule.runningSince < STALE_RUN_MS) {
      fail("BUSY", "It's already running. The summary will show up in a moment.");
    }
    const cooldown = (await limit(ctx, "scheduleRunNowMinutes", guildId)) * 60 * 1000;
    if (!isOwner(ctx.actor.discordId) && schedule.lastRun && now - schedule.lastRun.at < cooldown) {
      const wait = Math.ceil((schedule.lastRun.at + cooldown - now) / 60_000);
      fail("COOLDOWN", `It just ran. Try again in ${wait} ${wait === 1 ? "minute" : "minutes"}.`);
    }
    await ctx.db.patch(scheduleId, { runningSince: now });
    await ctx.scheduler.runAfter(0, internal.autoSummaries.run, { scheduleId, until: now });
  },
});

// ------------------------------------------------------------ running

/** Cron: start every schedule that's due, and set when each runs next. */
export const startDue = internalMutation({
  args: {},
  handler: async (ctx) => {
    const now = Date.now();
    const due = await ctx.db
      .query("summarySchedules")
      .withIndex("by_next", (q) => q.gt("nextRunAt", 0).lte("nextRunAt", now))
      .take(50);
    for (const schedule of due) {
      const guild = await getGuild(ctx, schedule.guildId);
      const nextRunAt = nextRun(schedule, guild?.timezone ?? "UTC", now);
      if (!guild?.active) {
        await ctx.db.patch(schedule._id, { nextRunAt });
        continue;
      }
      if (!aiSettings(guild).summaries) {
        await ctx.db.patch(schedule._id, {
          nextRunAt,
          lastRun: { status: "failed", at: now, error: "AI summaries are off in this server." },
        });
        continue;
      }
      if (schedule.runningSince && now - schedule.runningSince < STALE_RUN_MS) {
        await ctx.db.patch(schedule._id, { nextRunAt });
        continue;
      }
      await ctx.db.patch(schedule._id, { nextRunAt, runningSince: now });
      await ctx.scheduler.runAfter(0, internal.autoSummaries.run, { scheduleId: schedule._id, until: now });
    }
  },
});

export const runContext = internalQuery({
  args: { scheduleId: v.id("summarySchedules") },
  handler: async (ctx, { scheduleId }) => {
    const schedule = await ctx.db.get(scheduleId);
    if (!schedule) return null;
    const guild = await getGuild(ctx, schedule.guildId);
    if (!guild?.active || !aiSettings(guild).summaries) return null;
    return { schedule, guildName: guild.name, failing: await failingChannels(ctx, schedule.guildId, "summaries") };
  },
});

/** Summarize everything from the last summary up to `until`, then post it. */
export const run = internalAction({
  args: { scheduleId: v.id("summarySchedules"), until: v.number() },
  handler: async (ctx, { scheduleId, until }) => {
    const data = await ctx.runQuery(internal.autoSummaries.runContext, { scheduleId });
    if (!data) {
      await ctx.runMutation(internal.autoSummaries.finish, { scheduleId });
      return;
    }
    const { schedule, guildName, failing: failingBefore } = data;
    try {
      if (!claudeConfigured()) fail("NOT_CONFIGURED", "AI summaries aren't set up on this bot (missing the AI provider key).");
      const since = schedule.coveredUntil ?? until - firstWindow(schedule.frequency);
      const channel = await discordRequest<{ name?: string }>(`/channels/${schedule.channelId}`);
      const me = await discordRequest<{ id: string }>("/users/@me");
      const fetched = await fetchRecent(schedule.channelId, SUMMARY_LIMITS.maxMessages, since);
      // Otto's own posts (like the last summary) don't count.
      const messages = readable(
        fetched.messages.filter((m) => Date.parse(m.timestamp) < until),
        me.id,
      );
      if (messages.length < schedule.minMessages) {
        // Too quiet: these roll into the next one.
        await ctx.runMutation(internal.autoSummaries.finish, {
          scheduleId,
          run: { status: "skipped", at: Date.now(), messageCount: messages.length },
        });
        return;
      }

      const summary = await summarizeMessages(
        messages,
        fetched.capped,
        {
          guildId: schedule.guildId,
          channelId: schedule.channelId,
          server: guildName,
          channel: channel.name ?? "channel",
        },
        ctx,
        "scheduledSummary",
      );
      // Checked before posting, so the buttons go out with the summary.
      const rate = await ctx.runQuery(internal.ratings.buttonsOnFor, { guildId: schedule.guildId });
      const message = {
        embeds: [
          summaryEmbed(summary, schedule.channelId, {
            title: schedule.frequency === "weekly" ? "Weekly summary" : "Daily summary",
            kept: "latest",
            maxMessages: SUMMARY_LIMITS.maxMessages,
          }),
        ],
        components: [summaryLinkRow(summary.firstUrl), ...(rate ? [ratingButtonRow()] : [])],
        allowed_mentions: { parse: [] },
      };
      const failed: string[] = [];
      const where = { guildId: schedule.guildId, feature: "summaries" as const };
      for (const channelId of targets(schedule)) {
        try {
          const posted = await postMessage(channelId, message);
          await notePostSuccess(ctx, { ...where, channelId }, failingBefore);
          if (rate) await makeRateable(ctx, { messageId: posted.id, guildId: schedule.guildId, channelId });
        } catch (error) {
          await notePostFailure(ctx, { ...where, channelId }, error);
          failed.push(`<#${channelId}>`);
          console.warn(`Scheduled summary ${scheduleId} couldn't post in ${channelId}`, error);
        }
      }
      const posted = targets(schedule).length - failed.length;
      await ctx.runMutation(internal.autoSummaries.finish, {
        scheduleId,
        coveredUntil: posted > 0 ? until : undefined,
        run:
          failed.length === 0
            ? { status: "posted", at: Date.now(), messageCount: messages.length }
            : {
                status: "failed",
                at: Date.now(),
                error: `Otto can't post in ${listWords(failed)}. ${allowOttoText(
                  FEATURE_NEEDS.summaries,
                  failed.length === 1 ? failed[0] : "each channel",
                )}`,
              },
      });
    } catch (error) {
      await reportError("Scheduled summary failed", error, { scheduleId });
      await ctx.runMutation(internal.autoSummaries.finish, {
        scheduleId,
        run: { status: "failed", at: Date.now(), error: errorText(error) },
      });
    }
  },
});

/**
 * Count the votes on a summary Otto posted with rating buttons. If that
 * fails, the summary still counts as posted; its buttons say it can't be rated.
 */
async function makeRateable(ctx: ActionCtx, reply: { messageId: string; guildId: string; channelId: string }) {
  try {
    await ctx.runMutation(internal.ratings.registerPosted, { ...reply, feature: "scheduled summary", buttons: true });
  } catch (error) {
    console.warn(`Couldn't register ${reply.messageId} for rating`, error);
  }
}

function errorText(error: unknown) {
  if (error instanceof ConvexError) {
    const data = error.data as { message?: string };
    if (data?.message) return data.message;
  }
  if (error instanceof DiscordApiError) {
    if (error.status === 403) return `Otto can't read the channel it summarizes. ${allowOttoText(READ_NEEDS)}`;
    if (error.status === 404) return "The channel is gone.";
    return `Discord returned an error (${error.status}).`;
  }
  return "Something went wrong while summarizing.";
}

export const finish = internalMutation({
  args: {
    scheduleId: v.id("summarySchedules"),
    run: v.optional(vSummaryRun),
    /** Set when something was posted: the next summary starts here. */
    coveredUntil: v.optional(v.number()),
  },
  handler: async (ctx, { scheduleId, run, coveredUntil }) => {
    const schedule = await ctx.db.get(scheduleId);
    if (!schedule) return;
    await ctx.db.patch(scheduleId, {
      runningSince: undefined,
      ...(run ? { lastRun: run } : {}),
      ...(coveredUntil !== undefined ? { coveredUntil } : {}),
    });
    if (coveredUntil !== undefined) await countUse(ctx, "scheduled summary");
  },
});
