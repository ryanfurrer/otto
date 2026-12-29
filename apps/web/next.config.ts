import type { NextConfig } from "next"

import { assertDemoModeAllowed } from "./lib/demo/guard"

// Demo mode (NEXT_PUBLIC_DEMO_MODE=1) is for local screenshots. Stop the build or server
// right here if it is on where it must not be (Vercel, or a production build or start).
assertDemoModeAllowed(process.env)

// Analytics (docs/analytics.md). PostHog's requests go through this site, so ad
// blockers that block PostHog's domain don't drop them. Node loads this file
// on its own, so it can't import app code: PROXY_PATH in
// lib/analytics/config.ts must match POSTHOG_PROXY (a test checks).
const POSTHOG_PROXY = "/otto-relay"
// PostHog's US cloud, unless the env var picks another host. Must match
// DEFAULT_POSTHOG_HOST in lib/analytics/config.ts.
const DEFAULT_POSTHOG_HOST = "https://us.i.posthog.com"
const posthogHost = (process.env.NEXT_PUBLIC_POSTHOG_HOST || DEFAULT_POSTHOG_HOST).replace(/\/$/, "")
const analyticsOn = Boolean(process.env.NEXT_PUBLIC_POSTHOG_PROJECT_TOKEN)

/** PostHog Cloud serves its scripts from a separate host; a self-hosted PostHog serves everything itself. */
function posthogRewrites() {
  const region = posthogHost.match(/^https:\/\/(us|eu)\.i\.posthog\.com$/)?.[1]
  const assets = region ? `https://${region}-assets.i.posthog.com` : posthogHost
  // The asset paths must come before the catch-all.
  return [
    { source: `${POSTHOG_PROXY}/static/:path*`, destination: `${assets}/static/:path*` },
    { source: `${POSTHOG_PROXY}/array/:path*`, destination: `${assets}/array/:path*` },
    { source: `${POSTHOG_PROXY}/:path*`, destination: `${posthogHost}/:path*` },
  ]
}

const nextConfig: NextConfig = {
  // Always defined, so the bundler sees demo mode as a constant ("" or "1") and leaves the demo code
  // out of the browser bundle when it's off.
  env: {
    NEXT_PUBLIC_DEMO_MODE: process.env.NEXT_PUBLIC_DEMO_MODE ?? "",
    NEXT_PUBLIC_DEMO_ALLOW_PRODUCTION: process.env.NEXT_PUBLIC_DEMO_ALLOW_PRODUCTION ?? "",
  },
  // Server Hub preview images are drawn on request and read these from disk.
  outputFileTracingIncludes: {
    "/hub/[guildId]/og": ["./assets/fonts/**/*", "./public/otto-logo.png"],
  },
  async redirects() {
    return [
      // The leaderboard page became the Server Hub. Links already shared (and
      // link previews already cached) keep working, query string and all.
      { source: "/leaderboard/:path*", destination: "/hub/:path*", permanent: true },
      // Member settings became Account settings, reachable from every mode. Links in
      // Discord messages Otto already sent keep working.
      { source: "/me/settings", destination: "/account", permanent: false },
    ]
  },
  // PostHog's own paths end in a slash, so Next mustn't redirect them.
  skipTrailingSlashRedirect: analyticsOn,
  async rewrites() {
    return analyticsOn ? posthogRewrites() : []
  },
}

export default nextConfig
