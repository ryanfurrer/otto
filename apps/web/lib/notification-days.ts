/** Which day a notification goes under on the list page, by the viewer's own days. */
export type NoticeDay = "Today" | "Yesterday" | "Earlier"

export function noticeDay(at: number, now: number = Date.now()): NoticeDay {
  const startOfToday = new Date(now).setHours(0, 0, 0, 0)
  const startOfYesterday = new Date(startOfToday - 1).setHours(0, 0, 0, 0)
  if (at >= startOfToday) return "Today"
  return at >= startOfYesterday ? "Yesterday" : "Earlier"
}

/** Groups a newest-first list under Today, Yesterday and Earlier, keeping the order. */
export function groupByDay<T extends { lastAt: number }>(notices: T[], now: number = Date.now()) {
  const groups: { label: NoticeDay; notices: T[] }[] = []
  for (const notice of notices) {
    const label = noticeDay(notice.lastAt, now)
    const last = groups.at(-1)
    if (last?.label === label) last.notices.push(notice)
    else groups.push({ label, notices: [notice] })
  }
  return groups
}
