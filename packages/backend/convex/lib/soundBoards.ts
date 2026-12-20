/**
 * Soundboard trackers' "Top sounds" boards: how often each sound was played,
 * and by whom. Kept as plays are counted (`addSoundPlay`) and read by
 * `leaderboards.get` with `view: "sounds"`. Both tables can be rebuilt from
 * the tracker's play events (`trackers.rebuildTracker`).
 */
import type { Doc, Id } from "../_generated/dataModel";
import type { MutationCtx, QueryCtx } from "../_generated/server";
import { hiddenFromBoards } from "./boards";
import type { Bucket, Period } from "./periods";

/** Count one play of `soundId` by `userId` on every board it belongs to. */
export async function addSoundPlay(
  ctx: MutationCtx,
  tracker: Doc<"trackers">,
  userId: string,
  soundId: string,
  buckets: Bucket[],
) {
  for (const { period, bucket } of buckets) {
    const board = { trackerId: tracker._id, period, bucket };
    const total = await ctx.db
      .query("trackerSoundTotals")
      .withIndex("by_board_sound", (q) =>
        q.eq("trackerId", board.trackerId).eq("period", period).eq("bucket", bucket).eq("soundId", soundId),
      )
      .unique();
    if (total) await ctx.db.patch(total._id, { count: total.count + 1 });
    else await ctx.db.insert("trackerSoundTotals", { guildId: tracker.guildId, ...board, soundId, count: 1 });

    const player = await ctx.db
      .query("trackerSoundPlayers")
      .withIndex("by_sound_user", (q) =>
        q
          .eq("trackerId", board.trackerId)
          .eq("period", period)
          .eq("bucket", bucket)
          .eq("soundId", soundId)
          .eq("userId", userId),
      )
      .unique();
    if (player) await ctx.db.patch(player._id, { count: player.count + 1 });
    else await ctx.db.insert("trackerSoundPlayers", { guildId: tracker.guildId, ...board, soundId, userId, count: 1 });
  }
}

/** Most players named under each sound. */
export const PLAYERS_SHOWN = 3;

/** The top `limit` sounds on one board, most played first. */
export async function topSounds(
  ctx: QueryCtx,
  trackerId: Id<"trackers">,
  period: Period,
  bucket: string,
  limit: number,
) {
  return await ctx.db
    .query("trackerSoundTotals")
    .withIndex("by_board", (q) => q.eq("trackerId", trackerId).eq("period", period).eq("bucket", bucket))
    .order("desc")
    .take(limit);
}

/** Who played one sound the most on a board, without people who hide themselves from leaderboards. */
export async function topPlayers(
  ctx: QueryCtx,
  trackerId: Id<"trackers">,
  period: Period,
  bucket: string,
  soundId: string,
) {
  const rows = [];
  const players = ctx.db
    .query("trackerSoundPlayers")
    .withIndex("by_sound", (q) =>
      q.eq("trackerId", trackerId).eq("period", period).eq("bucket", bucket).eq("soundId", soundId),
    )
    .order("desc");
  for await (const row of players) {
    if (await hiddenFromBoards(ctx, row.userId)) continue;
    rows.push(row);
    if (rows.length >= PLAYERS_SHOWN) break;
  }
  return rows;
}
