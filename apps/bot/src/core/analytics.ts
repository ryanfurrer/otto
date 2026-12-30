import { cleanExceptionProperties, repeatGuard } from "@repo/backend/convex/lib/errorReport";
import { type EventMessage, PostHog } from "posthog-node";
import { env } from "./env";

/**
 * Bot analytics (docs/analytics.md): one `command_used` event each time a slash
 * command, mention command or context menu command runs. Totals only: the
 * command's name and kind, and nothing about the server, the channel, who ran
 * it or what they typed. Error reports (report.ts) go through the same client.
 * Off unless POSTHOG_PROJECT_TOKEN is set.
 */

export type CommandKind = "slash" | "mention" | "context_menu";

/** What `command_used` sends. */
export type CommandUsed = { command: string; kind: CommandKind };

/** recordUse's feature prefixes, and the kind each one is. */
const KINDS: Record<string, CommandKind> = { command: "slash", mention: "mention", app: "context_menu" };

/**
 * The event for one of recordUse's features ("command:/remind set",
 * "mention:reply", "app:Remind me about this"), or null for anything else.
 * Tracker commands are already counted together as "tracker", since each
 * server names its own.
 */
export function commandUsed(feature: string): CommandUsed | null {
  const split = feature.indexOf(":");
  const kind = KINDS[feature.slice(0, split)];
  const command = feature.slice(split + 1);
  if (split < 0 || !kind || !command) return null;
  return { command, kind };
}

/** PostHog's last step before queueing an event: clean error reports, and drop ones just sent. */
export function errorFilter(allow = repeatGuard()) {
  return (event: EventMessage | null) => {
    if (event?.event !== "$exception") return event;
    const properties = cleanExceptionProperties(event.properties ?? {}, "bot");
    return allow(properties.$exception_fingerprint) ? { ...event, properties } : null;
  };
}

let client: PostHog | null | undefined;

/** The shared client, made on first use. Null while analytics is off. */
function posthog() {
  if (client !== undefined) return client;
  const token = env.posthogProjectToken;
  if (!token) return (client = null);
  // capture() only queues: events go out in batches of 20, or every 10 seconds.
  client = new PostHog(token, {
    host: env.posthogHost,
    flushAt: 20,
    flushInterval: 10_000,
    disableGeoip: true,
    before_send: errorFilter(),
  });
  client.on("error", (error) => console.warn("PostHog error", error));
  return client;
}

/** Count one command run. Never throws and never waits, so it can't slow or break a command. */
export function trackCommand(feature: string) {
  const properties = commandUsed(feature);
  if (!properties) return;
  try {
    // No distinctId: PostHog makes a random one and keeps no person profile.
    posthog()?.capture({
      event: "command_used",
      properties,
      disableGeoip: true,
      options: { process_person_profile: false },
    });
  } catch (error) {
    console.warn("Couldn't queue command_used", error);
  }
}

/** Queue one error report. Never throws. Use reportError (report.ts), which also logs. */
export function captureError(context: string, error: unknown) {
  try {
    posthog()?.captureException(error, { properties: { context } });
  } catch (failure) {
    console.warn("Couldn't queue an error report", failure);
  }
}

/** Send what's queued before the process exits. Does nothing while analytics is off. */
export async function shutdownAnalytics() {
  await client?.shutdown(5_000).catch((error: unknown) => console.warn("PostHog shutdown failed", error));
}

/** True when the token is set, so index.ts knows to flush on exit. */
export function analyticsEnabled() {
  return Boolean(env.posthogProjectToken);
}
