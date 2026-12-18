/**
 * Starts PostHog. Only loaded (with `import()`) when analytics is on, so
 * posthog-js isn't in the bundle anyone downloads otherwise.
 *
 * Product analytics only: pageviews and the events in events.ts. Everything
 * else PostHog can do is off here, whatever the project's settings say.
 */
import posthog from "posthog-js"

import { POSTHOG_HOST, POSTHOG_KEY, PROXY_PATH, posthogUiHost } from "./config"
import { sanitizeEventProperties } from "./sanitize"

export function startPostHog() {
  posthog.init(POSTHOG_KEY, {
    api_host: PROXY_PATH,
    ui_host: posthogUiHost(POSTHOG_HOST),
    defaults: "2026-08-30",
    // A person profile only for signed-in people, keyed by their Otto user id.
    person_profiles: "identified_only",
    // In the browser's storage, so no PostHog cookie rides along on every request.
    persistence: "localStorage",
    respect_dnt: true,
    // The Analytics component sends pageviews itself, with route names for paths.
    capture_pageview: false,
    capture_pageleave: false,
    // No clicks or page text, no replays, no heatmaps.
    autocapture: false,
    capture_dead_clicks: false,
    capture_heatmaps: false,
    disable_session_recording: true,
    capture_exceptions: false,
    capture_performance: false,
    // Nothing shown to people, and no extra scripts or flag calls.
    disable_surveys: true,
    disable_product_tours: true,
    disable_conversations: true,
    disable_web_experiments: true,
    advanced_disable_flags: true,
    disable_external_dependency_loading: true,
    mask_personal_data_properties: true,
    before_send: (event) => {
      if (event) sanitizeEventProperties(event, window.location.origin)
      return event
    },
  })
  return posthog
}
