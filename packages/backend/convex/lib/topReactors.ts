/**
 * "Show top reactors": a reaction tracker's second leaderboard, ranking who
 * reacted the most (counted reactions) instead of who got them. Off by default,
 * since it's a second set of rows to keep up for every reaction.
 *
 * Every counted reaction already records who gave it (`trackerEvents.reactorId`),
 * so turning it on fills in the past too. A job (topReactors.ts) clears any old
 * rows, then counts every event; new reactions count as they happen once the
 * clearing is done. Each event remembers the run that counted it
 * (`reactorRun`), so nothing is counted twice and removing a reaction only
 * uncounts what was counted.
 */
import { internal } from "../_generated/api";
import type { Doc } from "../_generated/dataModel";
import type { MutationCtx } from "../_generated/server";
import { adjustRows, type EmojiDeltas } from "./boards";

/** The run whose "Top reactors" counts are live, or null if new reactions shouldn't be counted there. */
export function liveReactorRun(tracker: Doc<"trackers">) {
  const state = tracker.topReactors;
  if (!tracker.showTopReactors || !state || state.stage === "clearing") return null;
  return state.run;
}

type ReactorEvent = Pick<Doc<"trackerEvents">, "reactorId" | "buckets" | "reactorRun">;

/** Whether this event is in the tracker's "Top reactors" counts. */
export function inReactorCounts(tracker: Doc<"trackers">, event: ReactorEvent) {
  const run = liveReactorRun(tracker);
  return run !== null && event.reactorRun === run;
}

/** Whether "Top reactors" is on but still counting reactions from before it was turned on. */
export function topReactorsCatchingUp(tracker: Doc<"trackers">) {
  return tracker.showTopReactors === true && tracker.topReactors?.stage !== "ready";
}

/** Change the reactor's "Top reactors" rows for an event that's in the counts. Does nothing otherwise. */
export async function adjustReactorTotals(
  ctx: MutationCtx,
  tracker: Doc<"trackers">,
  event: ReactorEvent,
  delta: number,
  emojis: EmojiDeltas = {},
) {
  if (!inReactorCounts(tracker, event)) return;
  await adjustRows(ctx, "trackerReactorTotals", tracker.guildId, tracker._id, event.reactorId, event.buckets, delta, emojis);
}

/**
 * Turn "Top reactors" on, or start it over (after a timezone change rebuilt the
 * buckets): a new run clears the old rows and counts everything again.
 */
export async function startTopReactors(ctx: MutationCtx, tracker: Doc<"trackers">) {
  const run = Math.max(Date.now(), (tracker.topReactors?.run ?? 0) + 1);
  await ctx.db.patch(tracker._id, { showTopReactors: true, topReactors: { run, stage: "clearing" } });
  await ctx.scheduler.runAfter(0, internal.topReactors.fill, { trackerId: tracker._id, run, phase: "clear" });
}

/** Turn "Top reactors" off and delete its rows in the background. */
export async function stopTopReactors(ctx: MutationCtx, tracker: Doc<"trackers">) {
  await ctx.db.patch(tracker._id, { showTopReactors: false, topReactors: undefined });
  await ctx.scheduler.runAfter(0, internal.topReactors.clear, { trackerId: tracker._id });
}
