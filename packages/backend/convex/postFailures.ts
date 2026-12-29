/**
 * Post problems: where Otto tried to post on its own but Discord said no,
 * so managers can see it on the dashboard instead of wondering why nothing
 * showed up. The senders call `notePostFailure` and `notePostSuccess` in
 * lib/postFailures.ts; this module keeps the table.
 */
import { v } from "convex/values";
import type { Doc } from "./_generated/dataModel";
import { internalMutation, type QueryCtx } from "./_generated/server";
import { getGuild, managerQuery } from "./lib/functions";
import { raiseNotice, resolveNotice, updateNotice } from "./lib/noticeCenter";
import { FEATURE_NEEDS, type PostFeature } from "./lib/postProblems";
import { vPostFeature, vPostProblemReason } from "./schema";

const HOUR_MS = 60 * 60 * 1000;
const DAY_MS = 24 * HOUR_MS;
/** A problem nobody has hit for this long is forgotten. */
export const POST_FAILURE_TTL_MS = 7 * DAY_MS;
/** How often Otto works out again which permissions it's missing in a channel that keeps failing. */
export const RECHECK_MS = HOUR_MS;

const vWhere = { guildId: v.string(), feature: vPostFeature, channelId: v.string() };

/** The notification for a problem: one per server, feature and channel, like the row itself. */
function noticeKey(where: { feature: PostFeature; channelId: string }) {
  return `postFailure:${where.feature}:${where.channelId}`;
}

async function find(
  ctx: Pick<QueryCtx, "db">,
  where: { guildId: string; feature: PostFeature; channelId: string },
) {
  return await ctx.db
    .query("postFailures")
    .withIndex("by_guild_feature_channel", (q) =>
      q.eq("guildId", where.guildId).eq("feature", where.feature).eq("channelId", where.channelId),
    )
    .unique();
}

/**
 * A post failed. Adds to the one row for this server, feature and channel
 * (so a broken channel stays one row however often it fails). Returns whether
 * the caller should work out which permissions are missing: for a new problem,
 * and at most hourly after that.
 */
export const record = internalMutation({
  args: { ...vWhere, reason: vPostProblemReason },
  handler: async (ctx, { reason, ...where }) => {
    const guild = await getGuild(ctx, where.guildId);
    if (!guild?.active) return { check: false };
    const now = Date.now();
    const row = await find(ctx, where);
    const canCheck = reason !== "unknownChannel";
    if (!row) {
      await ctx.db.insert("postFailures", { ...where, reason, firstSeen: now, lastSeen: now, count: 1 });
      await raiseNotice(ctx, {
        guildId: where.guildId,
        kind: "postFailure",
        key: noticeKey(where),
        data: { feature: where.feature, reason, missing: [], channelId: where.channelId },
      });
      return { check: canCheck };
    }
    // A different reason means the old list of missing permissions may be wrong.
    const changed = row.reason !== reason;
    await ctx.db.patch(row._id, {
      reason,
      lastSeen: now,
      count: row.count + 1,
      ...(changed ? { missing: undefined, checkedAt: undefined } : {}),
    });
    // Still failing: this only alerts again once a day (or if it was fixed in between).
    await raiseNotice(ctx, {
      guildId: where.guildId,
      kind: "postFailure",
      key: noticeKey(where),
      data: { feature: where.feature, reason, missing: changed ? [] : (row.missing ?? []), channelId: where.channelId },
    });
    const stale = changed || row.checkedAt === undefined || now - row.checkedAt >= RECHECK_MS;
    return { check: canCheck && stale };
  },
});

/** What Otto found it's missing in the channel. */
export const setMissing = internalMutation({
  args: { ...vWhere, missing: v.array(v.string()) },
  handler: async (ctx, { missing, ...where }) => {
    const row = await find(ctx, where);
    if (!row) return;
    await ctx.db.patch(row._id, { missing, checkedAt: Date.now() });
    // Now the notification can say which permissions.
    await updateNotice(ctx, {
      guildId: where.guildId,
      kind: "postFailure",
      key: noticeKey(where),
      data: { feature: where.feature, reason: row.reason, missing, channelId: where.channelId },
    });
  },
});

/** A post worked: the problem is fixed. */
export const clear = internalMutation({
  args: vWhere,
  handler: async (ctx, where) => {
    const row = await find(ctx, where);
    if (!row) return;
    await ctx.db.delete(row._id);
    await resolveNotice(ctx, where.guildId, noticeKey(where));
  },
});

/** Forget problems that haven't come up for a week (the channel was fixed or isn't used any more). */
export const prune = internalMutation({
  args: {},
  handler: async (ctx) => {
    const cutoff = Date.now() - POST_FAILURE_TTL_MS;
    const old = await ctx.db
      .query("postFailures")
      .withIndex("by_lastSeen", (q) => q.lt("lastSeen", cutoff))
      .take(500);
    for (const row of old) await ctx.db.delete(row._id);
  },
});

/** Where to fix a problem on the dashboard, relative to the server's pages. */
type Fix = {
  path: string;
  label: string;
  /** For one tracker's page: label it with the tracker's emoji (`trackerLabel` on the dashboard). */
  tracker?: { name: string; emojiDisplay: string };
};

/**
 * Which problems still matter, with where to fix each: a channel a live alert,
 * summary or tracker no longer uses isn't a problem any more, even before the
 * row is pruned.
 */
async function stillUsed(ctx: QueryCtx, guildId: string, rows: Doc<"postFailures">[]) {
  const features = new Set(rows.map((r) => r.feature));
  const [subs, schedules, trackers] = await Promise.all([
    features.has("liveAlerts")
      ? ctx.db
          .query("streamSubscriptions")
          .withIndex("by_guild", (q) => q.eq("guildId", guildId))
          .collect()
      : [],
    features.has("summaries")
      ? ctx.db
          .query("summarySchedules")
          .withIndex("by_guild", (q) => q.eq("guildId", guildId))
          .collect()
      : [],
    features.has("announcements")
      ? ctx.db
          .query("trackers")
          .withIndex("by_guild", (q) => q.eq("guildId", guildId))
          .collect()
      : [],
  ]);

  return (row: Doc<"postFailures">): Fix | undefined => {
    switch (row.feature) {
      case "liveAlerts":
        return subs.some((s) => s.channelId === row.channelId) ? { path: "streams", label: "Live alerts" } : undefined;
      case "summaries": {
        const used = schedules.some((s) =>
          (s.postChannelIds.length > 0 ? s.postChannelIds : [s.channelId]).includes(row.channelId),
        );
        return used ? { path: "summaries", label: "Summaries" } : undefined;
      }
      case "announcements": {
        const using = trackers.filter((t) => t.enabled && t.announce?.channelId === row.channelId);
        if (using.length === 0) return undefined;
        if (using.length > 1) return { path: "trackers", label: "Trackers" };
        return { path: `trackers/${encodeURIComponent(using[0].key)}`, label: using[0].name, tracker: { name: using[0].name, emojiDisplay: using[0].emojiDisplay } };
      }
    }
  };
}

/**
 * The server's current post problems, newest first, for the Overview and the
 * feature pages. `feature` narrows it to one feature.
 */
export const list = managerQuery({
  args: { feature: v.optional(vPostFeature) },
  handler: async (ctx, { guildId, feature }) => {
    const rows = await ctx.db
      .query("postFailures")
      .withIndex("by_guild_feature_channel", (q) =>
        feature ? q.eq("guildId", guildId).eq("feature", feature) : q.eq("guildId", guildId),
      )
      .collect();
    const fixFor = await stillUsed(ctx, guildId, rows);
    return rows
      .flatMap((row) => {
        const fix = fixFor(row);
        if (fix === undefined) return [];
        return [
          {
            _id: row._id,
            feature: row.feature,
            channelId: row.channelId,
            reason: row.reason,
            missing: row.missing ?? [],
            needs: FEATURE_NEEDS[row.feature],
            firstSeen: row.firstSeen,
            lastSeen: row.lastSeen,
            count: row.count,
            fix,
          },
        ];
      })
      .sort((a, b) => b.lastSeen - a.lastSeen);
  },
});
