/**
 * PostHog settings, shared by the browser code and next.config.ts (the proxy).
 * Analytics is on only when both env vars are set. With either missing, no
 * PostHog code loads and nothing is sent. See docs/analytics.md.
 */

export const POSTHOG_KEY = process.env.NEXT_PUBLIC_POSTHOG_KEY ?? ""
/** PostHog's ingest host for the project's region: https://us.i.posthog.com or https://eu.i.posthog.com. */
export const POSTHOG_HOST = process.env.NEXT_PUBLIC_POSTHOG_HOST ?? ""

export const ANALYTICS_ENABLED = POSTHOG_KEY !== "" && POSTHOG_HOST !== ""

/**
 * Events go to this path on our own domain, and next.config.ts forwards them
 * to PostHog, so ad blockers that block PostHog's domain don't drop them.
 * PostHog asks for a name that doesn't say "analytics" or "posthog". Must
 * match POSTHOG_PROXY in next.config.ts.
 */
export const PROXY_PATH = "/otto-relay"

/** The PostHog app, for links PostHog makes (the proxy hides the region). */
export function posthogUiHost(host: string) {
  const region = host.match(/^https:\/\/(us|eu)\.i\.posthog\.com\/?$/)?.[1]
  return region ? `https://${region}.posthog.com` : host.replace(/\/$/, "")
}
