/**
 * Matchups: two trackers put side by side, like Kudos vs Penalties. Nothing is
 * counted for a matchup. Its board is worked out from the two trackers' totals
 * when it's read, so making or deleting one never touches a count.
 */
import type { Doc, Id } from "../_generated/dataModel";
import type { QueryCtx } from "../_generated/server";
import { hiddenFromBoards } from "./boards";
import type { Period } from "./periods";

export const MAX_MATCHUPS = 5;
export const MAX_SECOND_WEIGHT = 100;

/** The most members read from each tracker. Two of these, with a check for each listed member, fit in one Convex query. */
const MAX_BOARD_ROWS = 5000;

export type MatchupSide = "first" | "second";
export type MatchupTrackers = { first: Id<"trackers">; second: Id<"trackers">; secondWeight: number };

export async function matchupsFor(ctx: { db: QueryCtx["db"] }, guildId: string) {
  return await ctx.db
    .query("matchups")
    .withIndex("by_guild", (q) => q.eq("guildId", guildId))
    .collect();
}

/** A matchup with its two trackers, or null if one is gone. */
export async function withTrackers(ctx: { db: QueryCtx["db"] }, matchup: Doc<"matchups">) {
  const [first, second] = await Promise.all([
    ctx.db.get(matchup.firstTrackerId),
    ctx.db.get(matchup.secondTrackerId),
  ]);
  return first && second ? { matchup, first, second } : null;
}

/** The server's matchups people can see: on, with both trackers on too. */
export async function shownMatchups(ctx: { db: QueryCtx["db"] }, guildId: string) {
  const all = await Promise.all((await matchupsFor(ctx, guildId)).map((m) => withTrackers(ctx, m)));
  return all.filter((m) => m !== null).filter((m) => m.matchup.enabled && m.first.enabled && m.second.enabled);
}

/** Which side someone is on and by how much. `side` is null when they're even. */
export function leadOf(first: number, second: number, secondWeight: number) {
  const difference = first - second * secondWeight;
  const side: MatchupSide | null = difference > 0 ? "first" : difference < 0 ? "second" : null;
  return { side, lead: Math.abs(difference) };
}

type Standing = { userId: string; first: number; second: number; lead: number };

/** The first `limit` people on a side, biggest lead first, without hidden people. Ties share a rank. */
async function ranked(ctx: QueryCtx, side: MatchupSide, standings: Standing[], limit: number) {
  const sorted = [...standings].sort(
    (a, b) => b.lead - a.lead || b[side] - a[side] || a.userId.localeCompare(b.userId),
  );
  const entries: (Standing & { rank: number })[] = [];
  for (const standing of sorted) {
    if (entries.length >= limit) break;
    if (await hiddenFromBoards(ctx, standing.userId)) continue;
    const previous = entries.at(-1);
    entries.push({ ...standing, rank: previous?.lead === standing.lead ? previous.rank : entries.length + 1 });
  }
  return entries;
}

/**
 * Where everyone lands between two trackers in one period. Hidden people count
 * in the totals and member counts (they aren't named) but aren't listed.
 */
export async function matchupStandings(
  ctx: QueryCtx,
  { first, second, secondWeight }: MatchupTrackers,
  period: Period,
  bucket: string,
  limit: number,
) {
  const rowsOf = (trackerId: Id<"trackers">) =>
    ctx.db
      .query("trackerTotals")
      .withIndex("by_board", (q) => q.eq("trackerId", trackerId).eq("period", period).eq("bucket", bucket))
      .order("desc")
      .take(MAX_BOARD_ROWS);
  const [firstRows, secondRows] = await Promise.all([rowsOf(first), rowsOf(second)]);

  const people = new Map<string, { first: number; second: number }>();
  for (const { userId, count } of firstRows) people.set(userId, { first: count, second: 0 });
  for (const { userId, count } of secondRows) {
    people.set(userId, { first: people.get(userId)?.first ?? 0, second: count });
  }

  const on: Record<MatchupSide, Standing[]> = { first: [], second: [] };
  const totals = { first: 0, second: 0 };
  let even = 0;
  for (const [userId, counts] of people) {
    totals.first += counts.first;
    totals.second += counts.second;
    const { side, lead } = leadOf(counts.first, counts.second, secondWeight);
    if (side) on[side].push({ userId, ...counts, lead });
    else even++;
  }

  const [firstEntries, secondEntries] = await Promise.all([
    ranked(ctx, "first", on.first, limit),
    ranked(ctx, "second", on.second, limit),
  ]);
  return {
    first: { total: totals.first, points: totals.first, members: on.first.length, entries: firstEntries },
    second: {
      total: totals.second,
      points: totals.second * secondWeight,
      members: on.second.length,
      entries: secondEntries,
    },
    /** People with counts who are exactly in the middle. */
    even,
  };
}
