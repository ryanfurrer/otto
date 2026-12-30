import { isExpected } from "@repo/backend/convex/lib/errorReport";
import { captureError, shutdownAnalytics } from "./analytics";
import { UserError } from "./errors";

/**
 * Log an error, and send it to PostHog when bot analytics is on
 * (docs/analytics.md, "Errors"). `context` says what failed, in fixed text:
 * server names, ids and what people typed go in `details`, which is only logged.
 */
export function reportError(context: string, error: unknown, details?: Record<string, unknown>) {
  console.error(context, ...(details ? [details] : []), error);
  if (!isExpected(error) && !(error instanceof UserError)) captureError(context, error);
}

/** Report errors nothing caught. An uncaught exception still stops the bot, once its report is sent. */
export function reportUncaughtErrors() {
  process.on("unhandledRejection", (error) => reportError("Unhandled rejection", error));
  process.on("uncaughtException", (error) => {
    reportError("Uncaught exception", error);
    void shutdownAnalytics().finally(() => process.exit(1));
  });
}
