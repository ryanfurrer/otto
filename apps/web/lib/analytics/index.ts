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

import { ANALYTICS_ENABLED } from "./config"
import type { AnalyticsEvent, AnalyticsEvents } from "./events"
import { sanitizePath } from "./sanitize"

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

/** Load PostHog early. Called from instrumentation-client.ts. */
export function initAnalytics() {
  void load()
}

/** Send one of the events in events.ts. */
export function track<E extends AnalyticsEvent>(event: E, properties: AnalyticsEvents[E]) {
  withPostHog((posthog) => posthog.capture(event, properties))
}

/** A page was shown. The path is sent as its route ("/g/[guildId]/trackers"). */
export function trackPageview(pathname: string) {
  withPostHog((posthog) =>
    posthog.capture("$pageview", { $current_url: window.location.origin + sanitizePath(pathname) })
  )
}

/** Tie this browser to a signed-in person, by their Otto user id only. */
export function identify(userId: string) {
  withPostHog((posthog) => {
    if (posthog.get_distinct_id() !== userId) posthog.identify(userId)
  })
}

/** Signed out: start a new anonymous id, so the next person isn't counted as them. */
export function forgetIdentity() {
  withPostHog((posthog) => {
    if (posthog.get_property("$user_state") === "identified") posthog.reset()
  })
}
