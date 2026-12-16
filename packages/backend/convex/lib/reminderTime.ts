/**
 * Reading "in 2 hours to stretch" or "tomorrow at 9am" into a time and the
 * thing to be reminded of. Clock times use the server's timezone.
 */
import * as chrono from "chrono-node";

export const REMINDER_MIN_MS = 60 * 1000;
export const REMINDER_MAX_MS = 366 * 24 * 60 * 60 * 1000;
/** When someone gives a day but no time ("tomorrow"), remind them at 9am. */
const DEFAULT_HOUR = 9;

/** Minutes ahead of UTC in `timeZone` at `ms`, e.g. -360 for Chicago in winter. */
export function offsetMinutes(timeZone: string, ms: number) {
  const name = new Intl.DateTimeFormat("en-US", { timeZone, timeZoneName: "longOffset" })
    .formatToParts(new Date(ms))
    .find((p) => p.type === "timeZoneName")?.value;
  const m = name && /GMT([+-])(\d{2}):(\d{2})/.exec(name);
  return m ? (m[1] === "-" ? -1 : 1) * (Number(m[2]) * 60 + Number(m[3])) : 0;
}

const HOUR = 60 * 60 * 1000;

function parseAt(text: string, now: number, offset: number) {
  const [result] = chrono.parse(text, { instant: new Date(now), timezone: offset }, { forwardDate: true });
  if (!result) return null;
  const start = result.start;
  let dueAt = start.date().getTime();
  if (!start.isCertain("hour")) {
    // "tomorrow", "next week", "march 10": a day without a time.
    const [y, m, d] = [start.get("year"), start.get("month"), start.get("day")];
    if (y !== null && m !== null && d !== null) {
      dueAt = Date.UTC(y, m - 1, d, DEFAULT_HOUR) - offset * 60 * 1000;
    }
  } else if (!start.isCertain("meridiem")) {
    // "at 3" almost always means the afternoon.
    const hour = start.get("hour") ?? 0;
    if (hour >= 1 && hour <= 7) {
      dueAt += 12 * HOUR;
      // Said at 1pm, "at 3" is 3pm today, not tomorrow.
      if (!start.isCertain("day") && dueAt - 24 * HOUR > now) dueAt -= 24 * HOUR;
    }
  }
  // "at 9" said at 10pm: the next one, tomorrow.
  if (dueAt <= now && !start.isCertain("day")) dueAt += 24 * HOUR;
  return { result, dueAt };
}

export type ParsedReminder = {
  dueAt: number;
  /** What to remind them of, with the time words taken out. Can be empty. */
  what: string;
  /** The time words as typed, e.g. "tomorrow at 9am". */
  whenText: string;
  /** True when they gave a clock time, so the server's timezone mattered. */
  usedClock: boolean;
};

/**
 * Find the time in `text` and return it with the rest of the text.
 * Returns null when there's no time in it.
 */
export function parseReminder(text: string, timeZone: string, now = Date.now()): ParsedReminder | null {
  let parsed = parseAt(text, now, offsetMinutes(timeZone, now));
  if (!parsed) return null;
  // Across a daylight saving change, read it again with the offset in effect then.
  const later = offsetMinutes(timeZone, parsed.dueAt);
  if (later !== offsetMinutes(timeZone, now)) parsed = parseAt(text, now, later) ?? parsed;

  const { result, dueAt } = parsed;
  const what = (text.slice(0, result.index) + " " + text.slice(result.index + result.text.length))
    .replace(/\s+/g, " ")
    .trim()
    .replace(/^about (?:this|that)\b\s*/i, "")
    .replace(/^(?:to|that|about|of)\s+/i, "")
    .replace(/\s+(?:to|at|on|in)$/i, "")
    .replace(/^(?:this|that)$/i, "")
    .trim();
  return {
    dueAt,
    what,
    whenText: result.text,
    usedClock: /\d\s*(?:am|pm)\b|\d:\d\d|\bat\s+\d|\bnoon\b|\bmidnight\b/i.test(result.text),
  };
}
