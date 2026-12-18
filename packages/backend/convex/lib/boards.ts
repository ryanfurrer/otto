/**
 * Reading leaderboard rows. People can hide themselves from every leaderboard
 * (a member setting on the dashboard), so boards skip them: they keep their
 * counts and still see their own stats, but aren't listed or ranked.
 */
import type { Id } from "../_generated/dataModel";
import type { QueryCtx } from "../_generated/server";
import type { Period } from "./periods";

export async function hiddenFromBoards(ctx: QueryCtx, userId: string) {
  const user = await ctx.db
    .query("users")
    .withIndex("by_discordId", (q) => q.eq("discordId", userId))
    .unique();
  return user?.hideFromLeaderboards === true;
}

/** The top `limit` rows of one board, highest first, without hidden people. */
export async function topRows(
  ctx: QueryCtx,
  trackerId: Id<"trackers">,
  period: Period,
  bucket: string,
  limit: number,
) {
  const rows = [];
  const board = ctx.db
    .query("trackerTotals")
    .withIndex("by_board", (q) => q.eq("trackerId", trackerId).eq("period", period).eq("bucket", bucket))
    .order("desc");
  for await (const row of board) {
    if (await hiddenFromBoards(ctx, row.userId)) continue;
    rows.push(row);
    if (rows.length >= limit) break;
  }
  return rows;
}

/**
 * Someone's place on one board: their count and rank (ties share a rank),
 * counting only people who aren't hidden. Null rank when they have nothing yet.
 */
export async function standingOn(
  ctx: QueryCtx,
  trackerId: Id<"trackers">,
  period: Period,
  bucket: string,
  userId: string,
) {
  const mine = await ctx.db
    .query("trackerTotals")
    .withIndex("by_board_user", (q) =>
      q.eq("trackerId", trackerId).eq("period", period).eq("bucket", bucket).eq("userId", userId),
    )
    .unique();
  const count = mine?.count ?? 0;
  if (count <= 0) return { count: 0, rank: null };
  let ahead = 0;
  const above = ctx.db
    .query("trackerTotals")
    .withIndex("by_board", (q) =>
      q.eq("trackerId", trackerId).eq("period", period).eq("bucket", bucket).gt("count", count),
    );
  for await (const row of above) {
    if (!(await hiddenFromBoards(ctx, row.userId))) ahead++;
  }
  return { count, rank: ahead + 1 };
}

/**
 * A whole board's uses of each emoji: "🚩 412, 🟨 98 across everyone". One
 * read: the totals are kept as reactions are counted (see
 * `trackers.adjustTotals`). Hidden people count here (they aren't named).
 * Null when the board has no totals yet, or while a counted row has no
 * breakdown (from before breakdowns), since the sum would come up short.
 */
export async function boardEmojiTotals(
  ctx: QueryCtx,
  trackerId: Id<"trackers">,
  period: Period,
  bucket: string,
) {
  const row = await ctx.db
    .query("trackerEmojiTotals")
    .withIndex("by_board", (q) => q.eq("trackerId", trackerId).eq("period", period).eq("bucket", bucket))
    .unique();
  if (!row?.complete) return null;
  return row.emojis.filter((e) => e.count > 0);
}
