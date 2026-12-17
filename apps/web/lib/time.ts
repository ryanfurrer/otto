const relative = new Intl.RelativeTimeFormat(undefined, { numeric: "auto" })

/** "5 minutes ago", "in 3 hours", "yesterday", "in 6 days". */
export function timeAgo(at: number) {
  const minutes = Math.round((at - Date.now()) / 60_000)
  if (Math.abs(minutes) < 60) return relative.format(minutes, "minute")
  const hours = Math.round(minutes / 60)
  if (Math.abs(hours) < 24) return relative.format(hours, "hour")
  return relative.format(Math.round(hours / 24), "day")
}

const timeOnly = new Intl.DateTimeFormat(undefined, { timeStyle: "short" })
const dayOnly = new Intl.DateTimeFormat(undefined, { month: "short", day: "numeric" })
const dayAndYear = new Intl.DateTimeFormat(undefined, { dateStyle: "medium" })

/** "Dec 14, 2025, 4:24 PM": the full time, for tables and hover titles. */
export const fullTime = new Intl.DateTimeFormat(undefined, { dateStyle: "medium", timeStyle: "short" })

/** "4:24 PM" today, "Dec 14" this year, "Dec 14, 2025" before that. */
export function shortTime(at: number) {
  const date = new Date(at)
  const now = new Date()
  if (date.toDateString() === now.toDateString()) return timeOnly.format(date)
  return date.getFullYear() === now.getFullYear() ? dayOnly.format(date) : dayAndYear.format(date)
}

/** "Dec 14" this year, "Dec 14, 2025" before that. */
export function shortDay(at: number) {
  const date = new Date(at)
  return date.getFullYear() === new Date().getFullYear() ? dayOnly.format(date) : dayAndYear.format(date)
}
