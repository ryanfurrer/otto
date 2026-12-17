import { describe, expect, test } from "vitest";
import { bucketForDate, bucketsFor, isValidTimezone, localDate, parseDate } from "./periods";

describe("isValidTimezone", () => {
  test("accepts IANA names", () => {
    expect(isValidTimezone("America/Chicago")).toBe(true);
    expect(isValidTimezone("UTC")).toBe(true);
  });
  test("rejects anything else", () => {
    expect(isValidTimezone("Central")).toBe(false);
    expect(isValidTimezone("America/Nowhere")).toBe(false);
  });
});

describe("localDate", () => {
  // 2026-12-15 03:00 UTC is still the 14th in Chicago (UTC-6).
  const ts = Date.UTC(2026, 11, 15, 3);
  test("uses the timezone's calendar day", () => {
    expect(localDate(ts, "America/Chicago")).toEqual({ year: 2026, month: 12, day: 14 });
    expect(localDate(ts, "UTC")).toEqual({ year: 2026, month: 12, day: 15 });
  });
});

describe("parseDate", () => {
  test("fills in the first day of a year or month", () => {
    expect(parseDate("2026")).toEqual({ year: 2026, month: 1, day: 1 });
    expect(parseDate("2026-12")).toEqual({ year: 2026, month: 12, day: 1 });
  });
  test("rejects impossible dates", () => {
    expect(parseDate("2026-02-30")).toBeNull();
    expect(parseDate("Dec 15")).toBeNull();
  });
});

describe("bucketForDate", () => {
  // Wednesday 16 December 2026.
  const wed = { year: 2026, month: 12, day: 16 };
  test("weeks start on the server's chosen day", () => {
    expect(bucketForDate("week", wed, "monday")).toBe("2026-12-14");
    expect(bucketForDate("week", wed, "sunday")).toBe("2026-12-13");
  });
  test("a Sunday belongs to the week before when weeks start Monday", () => {
    expect(bucketForDate("week", { year: 2026, month: 12, day: 20 }, "monday")).toBe("2026-12-14");
  });
  test("weeks can cross a year", () => {
    expect(bucketForDate("week", { year: 2027, month: 1, day: 1 }, "monday")).toBe("2026-12-28");
  });
  test("other periods", () => {
    expect(bucketForDate("day", wed, "monday")).toBe("2026-12-16");
    expect(bucketForDate("month", wed, "monday")).toBe("2026-12");
    expect(bucketForDate("year", wed, "monday")).toBe("2026");
    expect(bucketForDate("all", wed, "monday")).toBe("all");
  });
});

test("bucketsFor gives one bucket per period", () => {
  const buckets = bucketsFor(Date.UTC(2026, 11, 16, 18), "America/Chicago", "monday");
  expect(buckets.map((b) => b.period)).toEqual(["day", "week", "month", "year", "all"]);
});
