/**
 * Product analytics (PostHog). Every function here does nothing when
 * analytics is off (no env vars), when the browser sends Do Not Track or
 * Global Privacy Control, or on the server. PostHog loads on first use.
 *
 *   track("tracker_created", { kind: "reaction" })
 *
 * Events and their properties are listed in events.ts.
 */
import type { PostHog } from "posthog-js"

import { isExpected } from "@repo/backend/convex/lib/errorReport"

import { ANALYTICS_ENABLED } from "./config"
import type { AnalyticsEvent, AnalyticsEvents, EventArgs } from "./events"
import { sanitizePath } from "./sanitize"
import { settingEvents } from "./settings"

export { ANALYTICS_ENABLED } from "./config"
export type { AnalyticsEvent, AnalyticsEvents } from "./events"

let loading: Promise<PostHog | null> | null = null

/** The browser asked not to be tracked. */
function optedOut() {
  const nav = navigator as Navigator & { globalPrivacyControl?: boolean }
  const dnt = nav.doNotTrack ?? (window as Window & { doNotTrack?: string }).doNotTrack
  return dnt === "1" || dnt === "yes" || nav.globalPrivacyControl === true
}

function load(): Promise<PostHog | null> {
  if (!ANALYTICS_ENABLED || typeof window === "undefined") return Promise.resolve(null)
  loading ??= optedOut() ? Promise.resolve(null) : import("./posthog").then((m) => m.startPostHog()).catch(() => null)
  return loading
}

function withPostHog(run: (posthog: PostHog) => void) {
  if (!ANALYTICS_ENABLED) return
  void load().then((posthog) => {
    if (posthog) run(posthog)
  })
}

/** Load PostHog early, and watch for errors nothing catches. Called from instrumentation-client.ts. */
export function initAnalytics() {
  if (!ANALYTICS_ENABLED) return
  void load()
  window.addEventListener("error", (event) => captureUncaught(event.error))
  window.addEventListener("unhandledrejection", (event) => captureUncaught(event.reason))
}

/** Browser extensions run in the page too. Only errors with this site's code in their stack are ours. */
function captureUncaught(error: unknown) {
  if (error instanceof Error && error.stack?.includes(window.location.origin)) captureError("Uncaught error", error)
}

function captureError(context: string, error: unknown) {
  if (!isExpected(error)) withPostHog((posthog) => posthog.captureException(error, { context }))
}

/**
 * Log an error, and send it to PostHog when analytics is on (docs/analytics.md, "Errors").
 * `context` says what failed, in fixed text: never names or ids.
 */
export function reportError(context: string, error: unknown) {
  console.error(context, error)
  captureError(context, error)
}

/** Send one of the events in events.ts. Events with no properties take none. */
export function track<E extends AnalyticsEvent>(event: E, ...[properties]: EventArgs<E>) {
  withPostHog((posthog) => posthog.capture(event, properties ?? {}))
}

/** A settings page saved some changes: one `setting_changed` for each key. Values are filtered in settings.ts. */
export function trackSettings(area: AnalyticsEvents["setting_changed"]["area"], changes: Record<string, unknown>) {
  for (const properties of settingEvents(area, changes)) track("setting_changed", properties)
}

/** A page was shown. The path is sent as its route ("/g/[guildId]/trackers"). */
export function trackPageview(pathname: string) {
  withPostHog((posthog) =>
    posthog.capture("$pageview", { $current_url: window.location.origin + sanitizePath(pathname) })
  )
}
