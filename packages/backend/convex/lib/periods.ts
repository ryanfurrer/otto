/**
 * Leaderboard periods. Every reaction is counted into one bucket per period,
 * computed in the guild's timezone at the moment of the reaction:
 *
 *   day   -> "2026-12-14"         (calendar day)
 *   week  -> "2026-12-14"         (date the calendar week starts on)
 *   month -> "2026-12"
 *   year  -> "2026"               (calendar year, i.e. YTD for the current one)
 *   all   -> "all"
 */
import { v, type Infer } from "convex/values";

export const PERIODS = ["day", "week", "month", "year", "all"] as const;
export type Period = (typeof PERIODS)[number];
export const vPeriod = v.union(
  v.literal("day"),
  v.literal("week"),
  v.literal("month"),
  v.literal("year"),
  v.literal("all"),
);

export const vWeekStart = v.union(v.literal("monday"), v.literal("sunday"));
export type WeekStart = Infer<typeof vWeekStart>;

export const vBucket = v.object({ period: vPeriod, bucket: v.string() });
export type Bucket = Infer<typeof vBucket>;

export const PERIOD_LABELS: Record<Period, string> = {
  day: "Daily",
  week: "Weekly",
  month: "Monthly",
  year: "Yearly",
  all: "All-time",
};

const DAY_MS = 86_400_000;

/** A calendar date, in whatever timezone it was computed for. */
export type LocalDate = { year: number; month: number; day: number };

export function isValidTimezone(timezone: string): boolean {
  try {
    new Intl.DateTimeFormat("en-US", { timeZone: timezone });
    return true;
  } catch {
    return false;
  }
}

/** The calendar date of `timestamp` in `timezone`. */
export function localDate(timestamp: number, timezone: string): LocalDate {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone: timezone,
    year: "numeric",
    month: "numeric",
    day: "numeric",
  }).formatToParts(new Date(timestamp));
  const get = (type: string) =>
    Number(parts.find((p) => p.type === type)?.value);
  return { year: get("year"), month: get("month"), day: get("day") };
}

const pad = (n: number, width = 2) => String(n).padStart(width, "0");

export function formatDate({ year, month, day }: LocalDate): string {
  return `${pad(year, 4)}-${pad(month)}-${pad(day)}`;
}

/** Parse "YYYY", "YYYY-MM" or "YYYY-MM-DD" into the first date it covers. */
export function parseDate(input: string): LocalDate | null {
  const match = /^(\d{4})(?:-(\d{1,2})(?:-(\d{1,2}))?)?$/.exec(input.trim());
  if (!match) return null;
  const year = Number(match[1]);
  const month = match[2] ? Number(match[2]) : 1;
  const day = match[3] ? Number(match[3]) : 1;
  const check = new Date(Date.UTC(year, month - 1, day));
  if (
    check.getUTCFullYear() !== year ||
    check.getUTCMonth() !== month - 1 ||
    check.getUTCDate() !== day
  ) {
    return null;
  }
  return { year, month, day };
}

/** The bucket key of `period` containing the calendar date `date`. */
export function bucketForDate(
  period: Period,
  date: LocalDate,
  weekStart: WeekStart,
): string {
  switch (period) {
    case "day":
      return formatDate(date);
    case "week": {
      const utc = Date.UTC(date.year, date.month - 1, date.day);
      const dow = new Date(utc).getUTCDay(); // 0 = Sunday
      const offset = weekStart === "monday" ? (dow + 6) % 7 : dow;
      const start = new Date(utc - offset * DAY_MS);
      return formatDate({
        year: start.getUTCFullYear(),
        month: start.getUTCMonth() + 1,
        day: start.getUTCDate(),
      });
    }
    case "month":
      return `${pad(date.year, 4)}-${pad(date.month)}`;
    case "year":
      return pad(date.year, 4);
    case "all":
      return "all";
  }
}

/** Every bucket a reaction at `timestamp` counts toward. */
export function bucketsFor(
  timestamp: number,
  timezone: string,
  weekStart: WeekStart,
): Bucket[] {
  const date = localDate(timestamp, timezone);
  return PERIODS.map((period) => ({
    period,
    bucket: bucketForDate(period, date, weekStart),
  }));
}

const MONTHS = [
  "January",
  "February",
  "March",
  "April",
  "May",
  "June",
  "July",
  "August",
  "September",
  "October",
  "November",
  "December",
];

/** A human label for a bucket, e.g. "Week of Dec 14, 2026". */
export function bucketLabel(period: Period, bucket: string): string {
  const date = parseDate(bucket);
  if (period === "all" || !date) return "All-time";
  const short = `${MONTHS[date.month - 1].slice(0, 3)} ${date.day}, ${date.year}`;
  switch (period) {
    case "day":
      return short;
    case "week":
      return `Week of ${short}`;
    case "month":
      return `${MONTHS[date.month - 1]} ${date.year}`;
    case "year":
      return String(date.year);
  }
}
