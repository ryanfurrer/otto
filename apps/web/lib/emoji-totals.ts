export type EmojiCount = { emoji: string; count: number }

/**
 * A board's each-emoji totals across everyone, when there's a line to show:
 * the tracker counts more than one emoji and the board has totals. A board
 * without (null, or none yet), like a past period from before a second emoji,
 * shows no line.
 */
export function shownEmojiTotals(emojiCount: number, totals: EmojiCount[] | null | undefined) {
  return emojiCount > 1 && totals && totals.length > 0 ? totals : null
}
