import type { NextConfig } from "next"

import { assertDemoModeAllowed } from "./lib/demo/guard"

// Demo mode (NEXT_PUBLIC_DEMO_MODE=1) is for local screenshots. Stop the build or server
// right here if it is on where it must not be (Vercel, or a production build or start).
assertDemoModeAllowed(process.env)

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
}

export default nextConfig
