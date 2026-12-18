/** Each-emoji counts on a leaderboard, kept apart from discord.js so they can be tested. */

type TrackerEmoji = { emoji: string; emojiDisplay: string };
type EmojiCount = { emoji: string; count: number };

/** "🙌 412  👏 98": the tracker's emoji in its order, leaving out any with no uses. Empty with no counts. */
export function emojiCounts(emojis: TrackerEmoji[], counts: EmojiCount[] | null | undefined) {
  return emojis
    .map((e) => ({ display: e.emojiDisplay, count: counts?.find((c) => c.emoji === e.emoji)?.count ?? 0 }))
    .filter((e) => e.count > 0)
    .map((e) => `${e.display} ${e.count}`)
    .join("  ");
}

/**
 * The board's "across everyone" line, for trackers with more than one emoji.
 * Empty when the board has no totals, like a past period from before the
 * tracker's second emoji.
 */
export function emojiTotalsLine(emojis: TrackerEmoji[], totals: EmojiCount[] | null | undefined) {
  if (emojis.length < 2) return "";
  const parts = emojiCounts(emojis, totals);
  return parts ? `-# ${parts} across everyone` : "";
}
