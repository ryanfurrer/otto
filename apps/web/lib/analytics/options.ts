/**
 * The options posthog.init gets. Kept apart from posthog.ts so tests can read
 * them without loading posthog-js.
 *
 * Pageviews, the events in events.ts and error reports (errors.ts) only.
 * Everything else PostHog can do is off here, whatever the project's settings say.
 */
import type { PostHogConfig } from "posthog-js"

import { cleanExceptionProperties, repeatGuard } from "@repo/backend/convex/lib/errorReport"

import { POSTHOG_HOST, PROXY_PATH, posthogUiHost } from "./config"
import { sanitizeEventProperties } from "./sanitize"

export function posthogOptions(siteOrigin: string): Partial<PostHogConfig> {
  const allowReport = repeatGuard()
  return {
    api_host: PROXY_PATH,
    ui_host: posthogUiHost(POSTHOG_HOST),
    defaults: "2026-08-30",
    // Cookieless: nothing in cookies, localStorage or sessionStorage. PostHog's
    // servers count visitors with a daily hash instead, so no ID is kept and no
    // consent banner is needed. The project's "Enable cookieless tracking"
    // setting must be on, or PostHog drops these events.
    cookieless_mode: "always",
    // No person profiles, so nobody is identified.
    person_profiles: "never",
    respect_dnt: true,
    // The Analytics component sends pageviews itself, with route names for paths.
    capture_pageview: false,
    capture_pageleave: false,
    // No clicks or page text, no replays, no heatmaps.
    autocapture: false,
    capture_dead_clicks: false,
    capture_heatmaps: false,
    disable_session_recording: true,
    // errors.ts sends errors itself, so ones from browser extensions stay out.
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
      if (!event) return null
      sanitizeEventProperties(event, siteOrigin)
      if (event.event !== "$exception") return event
      const properties = cleanExceptionProperties(event.properties, "website")
      return allowReport(properties.$exception_fingerprint) ? { ...event, properties } : null
    },
  }
}
