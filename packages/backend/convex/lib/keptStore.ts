/**
 * Reads and deletes on the kept Not-useful answers (convex/keptAnswers.ts),
 * shared by the ratings code, the staff review and the server erase.
 */
import type { MutationCtx, QueryCtx } from "../_generated/server";
import { usageDay } from "./usage";

const byMessage = (ctx: Pick<QueryCtx, "db">, messageId: string) =>
  ctx.db
    .query("keptAnswers")
    .withIndex("by_message", (q) => q.eq("messageId", messageId))
    .first();

/** Whether the text of this reply is already kept. */
export async function hasKept(ctx: Pick<QueryCtx, "db">, messageId: string) {
  return (await byMessage(ctx, messageId)) !== null;
}

/** Delete what's kept for a reply (its last Not-useful vote came off). Nothing is counted: nobody reviewed it. */
export async function dropKept(ctx: MutationCtx, messageId: string) {
  const row = await byMessage(ctx, messageId);
  if (row) await ctx.db.delete(row._id);
}

/** Add to today's anonymous count of how kept answers ended. */
export async function countOutcome(
  ctx: MutationCtx,
  outcome: "fixPrompt" | "savedReply" | "ignore" | "expired",
  by = 1,
) {
  const day = usageDay();
  const row = await ctx.db
    .query("keptAnswerOutcomes")
    .withIndex("by_day", (q) => q.eq("day", day))
    .unique();
  if (row) await ctx.db.patch(row._id, { [outcome]: row[outcome] + by });
  else {
    await ctx.db.insert("keptAnswerOutcomes", {
      day,
      fixPrompt: 0,
      savedReply: 0,
      ignore: 0,
      expired: 0,
      [outcome]: by,
    });
  }
}
