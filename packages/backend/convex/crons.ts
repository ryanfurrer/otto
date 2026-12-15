import { cronJobs } from "convex/server";
import { internal } from "./_generated/api";

const crons = cronJobs();

crons.daily(
  "reconcile twitch eventsub",
  { hourUTC: 9, minuteUTC: 0 },
  internal.streams.reconcile,
);

crons.weekly(
  "prune old stream announcements",
  { dayOfWeek: "monday", hourUTC: 10, minuteUTC: 0 },
  internal.streams.pruneAnnouncements,
);

export default crons;
