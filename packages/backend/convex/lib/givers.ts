/**
 * "Show who gives them": a reaction tracker's second leaderboard, ranking who
 * gave the most counted reactions instead of who got them. Off by default,
 * since it's a second set of rows to keep up for every reaction.
 *
 * Every counted reaction already records who gave it (`trackerEvents.reactorId`),
 * so turning it on fills in the past too. A job (givers.ts) clears any old
 * rows, then counts every event; new reactions count as they happen once the
 * clearing is done. Each event remembers the run that counted it
 * (`giverRun`), so nothing is counted twice and removing a reaction only
 * uncounts what was counted.
 */
import { internal } from "../_generated/api";
import type { Doc } from "../_generated/dataModel";
import type { MutationCtx } from "../_generated/server";
import { adjustRows, type EmojiDeltas } from "./boards";

/** The run whose "Given" counts are live, or null if new reactions shouldn't be counted there. */
export function liveGiverRun(tracker: Doc<"trackers">) {
  const givers = tracker.givers;
  if (!tracker.showGivers || !givers || givers.stage === "clearing") return null;
  return givers.run;
}

type GivenEvent = Pick<Doc<"trackerEvents">, "reactorId" | "buckets" | "giverRun">;

/** Whether this event is in the tracker's "Given" counts. */
export function inGiverCounts(tracker: Doc<"trackers">, event: GivenEvent) {
  const run = liveGiverRun(tracker);
  return run !== null && event.giverRun === run;
}

/** Whether "Given" is on but still counting reactions from before it was turned on. */
export function giversCatchingUp(tracker: Doc<"trackers">) {
  return tracker.showGivers === true && tracker.givers?.stage !== "ready";
}

/** Change the reactor's "Given" rows for an event that's in the counts. Does nothing otherwise. */
export async function adjustGiven(
  ctx: MutationCtx,
  tracker: Doc<"trackers">,
  event: GivenEvent,
  delta: number,
  emojis: EmojiDeltas = {},
) {
  if (!inGiverCounts(tracker, event)) return;
  await adjustRows(ctx, "trackerGiverTotals", tracker.guildId, tracker._id, event.reactorId, event.buckets, delta, emojis);
}

/**
 * Turn "Given" on, or start it over (after a timezone change rebuilt the
 * buckets): a new run clears the old rows and counts everything again.
 */
export async function startGivers(ctx: MutationCtx, tracker: Doc<"trackers">) {
  const run = Math.max(Date.now(), (tracker.givers?.run ?? 0) + 1);
  await ctx.db.patch(tracker._id, { showGivers: true, givers: { run, stage: "clearing" } });
  await ctx.scheduler.runAfter(0, internal.givers.fill, { trackerId: tracker._id, run, phase: "clear" });
}

/** Turn "Given" off and delete its rows in the background. */
export async function stopGivers(ctx: MutationCtx, tracker: Doc<"trackers">) {
  await ctx.db.patch(tracker._id, { showGivers: false, givers: undefined });
  await ctx.scheduler.runAfter(0, internal.givers.clear, { trackerId: tracker._id });
}
