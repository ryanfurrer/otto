/**
 * Counts for the staff Usage page: how often each command and feature is
 * used, across every server, per UTC day. Only counts are kept, never who or
 * where.
 */
import type { MutationCtx } from "../_generated/server";

/** Today's UTC date, YYYY-MM-DD. */
export function usageDay(now = Date.now()) {
  return new Date(now).toISOString().slice(0, 10);
}

/** Add one use of a feature, like "summary" or "command:/kudos". */
export async function countUse(ctx: MutationCtx, feature: string, by = 1) {
  const day = usageDay();
  const row = await ctx.db
    .query("usageDaily")
    .withIndex("by_day_feature", (q) => q.eq("day", day).eq("feature", feature))
    .unique();
  if (row) await ctx.db.patch(row._id, { count: row.count + by });
  else await ctx.db.insert("usageDaily", { day, feature, count: by });
}
