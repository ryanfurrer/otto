import { describe, expect, test } from "vitest"

import { groupByDay, noticeDay } from "./notification-days"

const noon = new Date(2026, 11, 18, 12, 0).getTime()
const HOUR = 60 * 60 * 1000

describe("noticeDay", () => {
  test("splits today, yesterday and earlier at midnight", () => {
    expect(noticeDay(noon - HOUR, noon)).toBe("Today")
    expect(noticeDay(noon - 13 * HOUR, noon)).toBe("Yesterday")
    expect(noticeDay(noon - 40 * HOUR, noon)).toBe("Earlier")
  })
})

describe("groupByDay", () => {
  test("keeps the newest-first order and groups neighbors", () => {
    const rows = [noon - HOUR, noon - 2 * HOUR, noon - 20 * HOUR, noon - 90 * HOUR].map((lastAt) => ({ lastAt }))
    const groups = groupByDay(rows, noon)
    expect(groups.map((g) => [g.label, g.notices.length])).toEqual([
      ["Today", 2],
      ["Yesterday", 1],
      ["Earlier", 1],
    ])
  })

  test("is empty for nothing", () => {
    expect(groupByDay([], noon)).toEqual([])
  })
})
