import type { NextConfig } from "next"

const nextConfig: NextConfig = {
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
