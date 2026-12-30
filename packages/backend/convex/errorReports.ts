/**
 * Reports failures of jobs nobody is waiting on: crons and scheduled functions.
 * Actions report themselves (lib/reportError.ts), but a mutation can't, since
 * it can't make requests and its writes roll back when it throws.
 */
import { makeFunctionReference } from "convex/server";
import { v } from "convex/values";
import { internal } from "./_generated/api";
import { internalAction as plainInternalAction, internalQuery } from "./_generated/server";
import { internalAction, reportError } from "./lib/reportError";

const MINUTE = 60_000;
/** Jobs get this long to finish before they're looked at. */
const SETTLE_MS = 5 * MINUTE;
const WINDOW_MS = 60 * MINUTE;
const JOBS_MAX = 2_000;

/** Runs a cron's mutation and reports it if it fails. Throws again, so the cron still shows as failed. */
export const runMutation = plainInternalAction({
  args: { name: v.string() },
  returns: v.null(),
  handler: async (ctx, { name }) => {
    try {
      await ctx.runMutation(makeFunctionReference<"mutation">(name), {});
    } catch (error) {
      await reportError(name, error);
      throw error;
    }
    return null;
  },
});

export const failedJobs = internalQuery({
  args: { from: v.number(), to: v.number() },
  returns: v.array(v.object({ name: v.string(), error: v.string() })),
  handler: async (ctx, { from, to }) => {
    const jobs = await ctx.db.system
      .query("_scheduled_functions")
      .withIndex("by_creation_time", (q) => q.gte("_creationTime", from).lt("_creationTime", to))
      .take(JOBS_MAX);
    return jobs.flatMap((job) => (job.state.kind === "failed" ? [{ name: job.name, error: job.state.error }] : []));
  },
});

/** The error Convex kept as text ("Uncaught TypeError: x is not a function\n    at …"), as an error again. */
function savedError(text: string) {
  const [, name, message] = text.match(/^(?:Uncaught )?(\w*Error): ([^\n]*)/) ?? [null, "Error", text.split("\n")[0]];
  const error = new Error(message);
  error.name = name;
  error.stack = text;
  return error;
}

/** Hourly: report scheduled functions that failed, once for each function. */
export const reportFailedJobs = internalAction({
  args: {},
  returns: v.null(),
  handler: async (ctx) => {
    const to = Date.now() - SETTLE_MS;
    const failed = await ctx.runQuery(internal.errorReports.failedJobs, { from: to - WINDOW_MS, to });
    const byName = new Map(failed.map((job) => [job.name, job.error]));
    for (const [name, error] of byName) {
      const failures = failed.filter((job) => job.name === name).length;
      await reportError(name.replace(/\.js:/, ":"), savedError(error), { failures });
    }
    return null;
  },
});
