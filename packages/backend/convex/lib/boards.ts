/**
 * Leaderboard rows. People can hide themselves from every leaderboard (a
 * member setting on the dashboard), so boards skip them: they keep their
 * counts and still see their own stats, but aren't listed or ranked.
 *
 * A board is either side of a tracker: `trackerTotals` ranks who got the most,
 * `trackerReactorTotals` who reacted the most (reaction trackers with "Show
 * top reactors" on). Both tables have the same fields and indexes.
 */
import type { Doc, Id } from "../_generated/dataModel";
import type { MutationCtx, QueryCtx } from "../_generated/server";
import type { Bucket, Period } from "./periods";

export type BoardTable = "trackerTotals" | "trackerReactorTotals";

/**
 * The tables are the same shape, so one set of code reads and writes both.
 * Convex's types can't follow a table name that's a union, so it's typed as
 * `trackerTotals` here.
 */
const same = (table: BoardTable) => table as "trackerTotals";

/** Changes to a row's per-emoji counts, by emoji match key. */
export type EmojiDeltas = Record<string, number>;

/** `n` for each emoji: the deltas for one event's emoji. */
export function eachEmoji(emojis: string[], n: number): EmojiDeltas {
  return Object.fromEntries(emojis.map((e) => [e, n]));
}

export type EmojiCount = { emoji: string; count: number };

/** Apply deltas to a row's per-emoji counts, dropping any that reach zero. */
export function applyEmojiDeltas(current: EmojiCount[], deltas: EmojiDeltas): EmojiCount[] {
  const counts = new Map(current.map((e) => [e.emoji, e.count]));
  for (const [emoji, delta] of Object.entries(deltas)) counts.set(emoji, (counts.get(emoji) ?? 0) + delta);
  return [...counts].filter(([, count]) => count > 0).map(([emoji, count]) => ({ emoji, count }));
}

/** Changes to a row's per-sound counts, by sound id (or `OTHER_SOUNDS`). Soundboard trackers. */
export type SoundDeltas = Record<string, number>;

/** Apply deltas to a row's per-sound counts, dropping any that reach zero. */
export function applySoundDeltas(current: { id: string; count: number }[], deltas: SoundDeltas) {
  const counts = new Map(current.map((s) => [s.id, s.count]));
  for (const [id, delta] of Object.entries(deltas)) counts.set(id, (counts.get(id) ?? 0) + delta);
  return [...counts].filter(([, count]) => count > 0).map(([id, count]) => ({ id, count }));
}

/** The change from one breakdown to another, by emoji. Zero changes are left out. */
export function emojiDiff(before: EmojiCount[] = [], after: EmojiCount[] = []): EmojiDeltas {
  const diff: EmojiDeltas = {};
  for (const { emoji, count } of after) diff[emoji] = (diff[emoji] ?? 0) + count;
  for (const { emoji, count } of before) diff[emoji] = (diff[emoji] ?? 0) - count;
  return Object.fromEntries(Object.entries(diff).filter(([, n]) => n !== 0));
}

/**
 * Change someone's rows on one side of a board: `delta` to the count, and
 * `emojis` to the per-emoji breakdown (trackers that count emoji). A delta of
 * 0 changes just the breakdown, for an emoji added to or taken off an already
 * counted reaction. `sounds` is the same for soundboard trackers' per-sound
 * breakdown. Returns how each bucket's emoji breakdown actually changed
 * (rows from before breakdowns don't), so board-wide emoji totals can follow.
 */
export async function adjustRows(
  ctx: MutationCtx,
  table: BoardTable,
  guildId: string,
  trackerId: Id<"trackers">,
  userId: string,
  buckets: Bucket[],
  delta: number,
  emojis: EmojiDeltas = {},
  sounds: SoundDeltas = {},
) {
  const hasEmojis = Object.keys(emojis).length > 0;
  const hasSounds = Object.keys(sounds).length > 0;
  const changed: { bucket: Bucket; emojis: EmojiDeltas }[] = [];
  const note = (bucket: Bucket, diff: EmojiDeltas) => {
    if (Object.keys(diff).length > 0) changed.push({ bucket, emojis: diff });
  };
  for (const b of buckets) {
    const { period, bucket } = b;
    const row = await ctx.db
      .query(same(table))
      .withIndex("by_board_user", (q) =>
        q.eq("trackerId", trackerId).eq("period", period).eq("bucket", bucket).eq("userId", userId),
      )
      .unique();
    if (row) {
      const count = row.count + delta;
      if (count <= 0) {
        await ctx.db.delete(row._id);
        if (row.emojis) note(b, emojiDiff(row.emojis, []));
        continue;
      }
      const patch: Partial<Doc<"trackerTotals">> = {};
      if (delta !== 0) patch.count = count;
      // Rows from before breakdowns stay without one until fillEmojiBreakdowns
      // runs, rather than show a breakdown of only the newest reactions.
      if (hasEmojis && row.emojis) {
        patch.emojis = applyEmojiDeltas(row.emojis, emojis);
        note(b, emojiDiff(row.emojis, patch.emojis));
      }
      if (hasSounds) patch.sounds = applySoundDeltas(row.sounds ?? [], sounds);
      if (Object.keys(patch).length > 0) await ctx.db.patch(row._id, patch);
    } else if (delta > 0) {
      const breakdown = hasEmojis ? applyEmojiDeltas([], emojis) : undefined;
      await ctx.db.insert(same(table), {
        guildId,
        trackerId,
        period,
        bucket,
        userId,
        count: delta,
        ...(breakdown ? { emojis: breakdown } : {}),
        ...(hasSounds ? { sounds: applySoundDeltas([], sounds) } : {}),
      });
      if (breakdown) note(b, emojiDiff([], breakdown));
    }
  }
  return changed;
}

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
  table: BoardTable = "trackerTotals",
) {
  const rows = [];
  const board = ctx.db
    .query(same(table))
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
