const relative = new Intl.RelativeTimeFormat(undefined, { numeric: "auto" })

/** "5 minutes ago", "in 3 hours", "yesterday", "in 6 days". */
export function timeAgo(at: number) {
  const minutes = Math.round((at - Date.now()) / 60_000)
  if (Math.abs(minutes) < 60) return relative.format(minutes, "minute")
  const hours = Math.round(minutes / 60)
  if (Math.abs(hours) < 24) return relative.format(hours, "hour")
  return relative.format(Math.round(hours / 24), "day")
}
