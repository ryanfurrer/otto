/**
 * PostHog settings, shared by the browser code and next.config.ts (the proxy).
 * Analytics is on only when the key is set. Without it, no PostHog code loads
 * and nothing is sent. See docs/analytics.md.
 */

export const POSTHOG_PROJECT_TOKEN = process.env.NEXT_PUBLIC_POSTHOG_PROJECT_TOKEN ?? ""
/** PostHog's US cloud. Must match DEFAULT_POSTHOG_HOST in next.config.ts. */
export const DEFAULT_POSTHOG_HOST = "https://us.i.posthog.com"
/** PostHog's ingest host. US cloud unless the env var says otherwise (EU cloud or self-hosted). */
export const POSTHOG_HOST = process.env.NEXT_PUBLIC_POSTHOG_HOST || DEFAULT_POSTHOG_HOST

/** Demo mode runs on fixture data, so it never reports to PostHog, even with a key set. */
export const ANALYTICS_ENABLED = POSTHOG_PROJECT_TOKEN !== "" && process.env.NEXT_PUBLIC_DEMO_MODE !== "1"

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
