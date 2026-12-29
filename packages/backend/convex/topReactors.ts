/**
 * Background jobs for "Show top reactors" (see lib/topReactors.ts): fill a
 * reaction tracker's "Top reactors" rows from its counted reactions, and delete them
 * when it's turned off.
 */
import { v } from "convex/values";
import { internal } from "./_generated/api";
import { internalMutation } from "./_generated/server";
import { adjustRows, type EmojiDeltas } from "./lib/boards";
import type { Bucket } from "./lib/periods";
import { eventEmojis } from "./trackers";

const CLEAR_PAGE = 200;
const COUNT_PAGE = 100;

/**
 * One step of a run. "clear" deletes the tracker's old rows; once they're
 * gone, new reactions start counting live. "count" then adds every event the
 * run hasn't counted yet, a page at a time. A run stops if "Top reactors" is turned
 * off or a newer run starts.
 */
export const fill = internalMutation({
  args: {
    trackerId: v.id("trackers"),
    run: v.number(),
    phase: v.union(v.literal("clear"), v.literal("count")),
    cursor: v.optional(v.union(v.string(), v.null())),
  },
  handler: async (ctx, { trackerId, run, phase, cursor }) => {
    const tracker = await ctx.db.get(trackerId);
    if (!tracker || !tracker.showTopReactors || tracker.topReactors?.run !== run) return;

    if (phase === "clear") {
      if (tracker.topReactors.stage !== "clearing") return;
      const rows = await ctx.db
        .query("trackerReactorTotals")
        .withIndex("by_tracker", (q) => q.eq("trackerId", trackerId))
        .take(CLEAR_PAGE);
      for (const row of rows) await ctx.db.delete(row._id);
      if (rows.length === CLEAR_PAGE) {
        await ctx.scheduler.runAfter(0, internal.topReactors.fill, { trackerId, run, phase: "clear" });
        return;
      }
      await ctx.db.patch(trackerId, { topReactors: { run, stage: "catchingUp" } });
      await ctx.scheduler.runAfter(0, internal.topReactors.fill, { trackerId, run, phase: "count", cursor: null });
      return;
    }

    const page = await ctx.db
      .query("trackerEvents")
      .withIndex("by_tracker", (q) => q.eq("trackerId", trackerId))
      .paginate({ cursor: cursor ?? null, numItems: COUNT_PAGE });
    // Add up each row's change first, then write each row once.
    const rows = new Map<string, { userId: string; bucket: Bucket; count: number; emojis: EmojiDeltas }>();
    for (const event of page.page) {
      // Counted live already (or by an earlier page).
      if (event.reactorRun === run) continue;
      const emojis = eventEmojis(event, tracker);
      await ctx.db.patch(event._id, { reactorRun: run });
      for (const bucket of event.buckets) {
        const key = `${event.reactorId}|${bucket.period}|${bucket.bucket}`;
        const row = rows.get(key) ?? { userId: event.reactorId, bucket, count: 0, emojis: {} };
        row.count++;
        for (const emoji of emojis) row.emojis[emoji] = (row.emojis[emoji] ?? 0) + 1;
        rows.set(key, row);
      }
    }
    for (const { userId, bucket, count, emojis } of rows.values()) {
      await adjustRows(ctx, "trackerReactorTotals", tracker.guildId, trackerId, userId, [bucket], count, emojis);
    }
    if (page.isDone) {
      await ctx.db.patch(trackerId, { topReactors: { run, stage: "ready" } });
    } else {
      await ctx.scheduler.runAfter(0, internal.topReactors.fill, {
        trackerId,
        run,
        phase: "count",
        cursor: page.continueCursor,
      });
    }
  },
});

/** Delete a tracker's "Top reactors" rows after it's turned off. Stops if it's turned back on (that run clears them). */
export const clear = internalMutation({
  args: { trackerId: v.id("trackers") },
  handler: async (ctx, { trackerId }) => {
    const tracker = await ctx.db.get(trackerId);
    if (tracker?.showTopReactors) return;
    const rows = await ctx.db
      .query("trackerReactorTotals")
      .withIndex("by_tracker", (q) => q.eq("trackerId", trackerId))
      .take(CLEAR_PAGE);
    for (const row of rows) await ctx.db.delete(row._id);
    if (rows.length === CLEAR_PAGE) await ctx.scheduler.runAfter(0, internal.topReactors.clear, { trackerId });
  },
});
