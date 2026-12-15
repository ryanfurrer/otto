export const PERIODS = [
  { value: "day", label: "Daily" },
  { value: "week", label: "Weekly" },
  { value: "month", label: "Monthly" },
  { value: "year", label: "Yearly" },
  { value: "all", label: "All-time" },
] as const

export type Period = (typeof PERIODS)[number]["value"]

const pad = (n: number) => String(n).padStart(2, "0")

/**
 * The date of the neighbouring period, given the bucket the server returned
 * ("2026-12-14", "2026-12" or "2026"). `step` is -1 for previous, +1 for next.
 */
export function shiftBucket(period: Period, bucket: string, step: number): string | undefined {
  const [y, m = 1, d = 1] = bucket.split("-").map(Number)
  if (!y || period === "all") return undefined
  const date = new Date(Date.UTC(y, m - 1, d))
  if (period === "day") date.setUTCDate(date.getUTCDate() + step)
  if (period === "week") date.setUTCDate(date.getUTCDate() + 7 * step)
  if (period === "month") date.setUTCMonth(date.getUTCMonth() + step)
  if (period === "year") date.setUTCFullYear(date.getUTCFullYear() + step)
  return `${date.getUTCFullYear()}-${pad(date.getUTCMonth() + 1)}-${pad(date.getUTCDate())}`
}
