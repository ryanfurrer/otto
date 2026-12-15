/**
 * Daily and weekly schedules, at an hour in the server's timezone. Pure, so
 * the bot and the web can describe schedules the same way the backend runs them.
 */

export type Frequency = "daily" | "weekly";

export type Schedule = {
  frequency: Frequency;
  /** 0-23, in the server's timezone. */
  hour: number;
  /** Weekly only: 0 = Sunday ... 6 = Saturday. */
  weekday?: number;
};

export const WEEKDAYS = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];

/** "9 PM", "12 AM". */
export function hourLabel(hour: number) {
  const h = hour % 12 === 0 ? 12 : hour % 12;
  return `${h} ${hour < 12 ? "AM" : "PM"}`;
}

/** "Every day at 9 PM", "Mondays at 9 AM". */
export function describeSchedule(s: Schedule) {
  return s.frequency === "weekly"
    ? `${WEEKDAYS[s.weekday ?? 1]}s at ${hourLabel(s.hour)}`
    : `Every day at ${hourLabel(s.hour)}`;
}

/** The parts of the wall clock in `timeZone` at `t`. */
function wallClock(t: number, timeZone: string) {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone,
    hourCycle: "h23",
    year: "numeric",
    month: "numeric",
    day: "numeric",
    hour: "numeric",
    minute: "numeric",
    second: "numeric",
  }).formatToParts(new Date(t));
  const get = (type: string) => Number(parts.find((p) => p.type === type)?.value);
  return { year: get("year"), month: get("month"), day: get("day"), hour: get("hour"), minute: get("minute"), second: get("second") };
}

/** How far `timeZone` is ahead of UTC at `t`, in ms. */
function offsetAt(t: number, timeZone: string) {
  const w = wallClock(t, timeZone);
  return Date.UTC(w.year, w.month - 1, w.day, w.hour, w.minute, w.second) - Math.floor(t / 1000) * 1000;
}

/** The moment it's `hour`:00 on that calendar date in `timeZone`. */
function zonedTime(year: number, month: number, day: number, hour: number, timeZone: string) {
  const wall = Date.UTC(year, month - 1, day, hour);
  // Twice, so a daylight saving change between the guess and the answer is accounted for.
  const first = wall - offsetAt(wall, timeZone);
  return wall - offsetAt(first, timeZone);
}

/** The next time the schedule fires, strictly after `after`. */
export function nextRun(s: Schedule, timeZone: string, after: number) {
  const today = wallClock(after, timeZone);
  for (let i = 0; i < 9; i++) {
    const date = new Date(Date.UTC(today.year, today.month - 1, today.day + i));
    if (s.frequency === "weekly" && date.getUTCDay() !== (s.weekday ?? 1)) continue;
    const at = zonedTime(date.getUTCFullYear(), date.getUTCMonth() + 1, date.getUTCDate(), s.hour, timeZone);
    if (at > after) return at;
  }
  // Unreachable for valid schedules; a day later keeps a bad one from spinning.
  return after + 24 * 60 * 60 * 1000;
}

/** How far back the first run looks, before there's a previous run to start from. */
export function firstWindow(frequency: Frequency) {
  return (frequency === "weekly" ? 7 : 1) * 24 * 60 * 60 * 1000;
}
