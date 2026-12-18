import { describe, expect, test } from "vitest"

import { shownEmojiTotals } from "./emoji-totals"

const totals = [
  { emoji: "🙌", count: 412 },
  { emoji: "👏", count: 98 },
]

describe("emoji totals line", () => {
  test("shows for a board with totals on a tracker with several emoji", () => {
    expect(shownEmojiTotals(2, totals)).toBe(totals)
  })

  test("is left out when the board has no totals, like a past period", () => {
    expect(shownEmojiTotals(2, null)).toBeNull()
    expect(shownEmojiTotals(2, undefined)).toBeNull()
    expect(shownEmojiTotals(2, [])).toBeNull()
  })

  test("is left out for one emoji", () => {
    expect(shownEmojiTotals(1, [{ emoji: "🙌", count: 4 }])).toBeNull()
  })
})
