import { cronJobs, type FunctionReference, getFunctionName } from "convex/server";
import { internal } from "./_generated/api";

const crons = cronJobs();

/** A mutation for errorReports.runMutation, so a failure is reported. Actions report their own. */
function job<M extends FunctionReference<"mutation", "internal">>(mutation: {} extends M["_args"] ? M : never) {
  return { name: getFunctionName(mutation) };
}

crons.daily(
  "reconcile twitch eventsub",
  { hourUTC: 9, minuteUTC: 0 },
  internal.streams.reconcile,
);

crons.weekly(
  "prune old stream announcements",
  { dayOfWeek: "monday", hourUTC: 10, minuteUTC: 0 },
  internal.errorReports.runMutation,
  job(internal.streams.pruneAnnouncements),
);

crons.interval(
  "check youtube feeds",
  { minutes: 5 },
  internal.youtube.pollFeeds,
);

crons.interval(
  "recheck upcoming and live youtube streams",
  { minutes: 2 },
  internal.errorReports.runMutation,
  job(internal.youtube.checkDue),
);

crons.daily(
  "renew youtube websub leases",
  { hourUTC: 9, minuteUTC: 30 },
  internal.youtube.renewLeases,
);

crons.interval(
  "start scheduled summaries",
  { minutes: 5 },
  internal.errorReports.runMutation,
  job(internal.autoSummaries.startDue),
);

crons.daily(
  "prune old summary usage",
  { hourUTC: 10, minuteUTC: 30 },
  internal.errorReports.runMutation,
  job(internal.summaries.pruneUsage),
);

crons.daily(
  "prune old ai helper usage",
  { hourUTC: 10, minuteUTC: 45 },
  internal.errorReports.runMutation,
  job(internal.aiHelpers.pruneUsage),
);

crons.daily(
  "prune old ask otto conversations",
  { hourUTC: 10, minuteUTC: 55 },
  internal.errorReports.runMutation,
  job(internal.agent.prune),
);

crons.daily(
  "prune old ai answer usage",
  { hourUTC: 10, minuteUTC: 50 },
  internal.errorReports.runMutation,
  job(internal.replies.pruneUsage),
);

crons.daily(
  "clear voters on old ratings",
  { hourUTC: 11, minuteUTC: 5 },
  internal.errorReports.runMutation,
  job(internal.ratings.clearOldVoters),
);

crons.daily(
  "delete not-useful answers kept 30 days without a review",
  { hourUTC: 11, minuteUTC: 10 },
  internal.errorReports.runMutation,
  job(internal.keptAnswers.prune),
);

crons.weekly(
  "group not-useful answers and remind the owner",
  { dayOfWeek: "monday", hourUTC: 15, minuteUTC: 0 },
  internal.keptAnswers.weeklyReview,
);

crons.hourly(
  "file waiting feedback in linear",
  { minuteUTC: 15 },
  internal.errorReports.runMutation,
  job(internal.feedback.sendWaiting),
);

crons.weekly(
  "prune old feedback",
  { dayOfWeek: "monday", hourUTC: 11, minuteUTC: 0 },
  internal.errorReports.runMutation,
  job(internal.feedback.prune),
);

crons.daily(
  "forget closed dms after a day",
  { hourUTC: 11, minuteUTC: 15 },
  internal.errorReports.runMutation,
  job(internal.notify.pruneClosedDms),
);

crons.daily(
  "clear saved media links expired over a week",
  { hourUTC: 11, minuteUTC: 45 },
  internal.errorReports.runMutation,
  job(internal.saved.pruneMediaLinks),
);

crons.daily(
  "prune old ai call records",
  { hourUTC: 11, minuteUTC: 30 },
  internal.errorReports.runMutation,
  job(internal.aiUsage.prune),
);

crons.daily(
  "forget post problems a week after the last failure",
  { hourUTC: 11, minuteUTC: 20 },
  internal.errorReports.runMutation,
  job(internal.postFailures.prune),
);

crons.daily(
  "delete notifications 30 days after they last came up",
  { hourUTC: 11, minuteUTC: 25 },
  internal.errorReports.runMutation,
  job(internal.notifications.prune),
);

crons.daily(
  "erase the data of servers Otto left 30 days ago",
  { hourUTC: 12, minuteUTC: 0 },
  internal.errorReports.runMutation,
  job(internal.guildData.purgeLeft),
);

crons.hourly(
  "report failed scheduled jobs",
  { minuteUTC: 40 },
  internal.errorReports.reportFailedJobs,
);

export default crons;
