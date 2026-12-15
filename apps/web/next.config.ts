import type { NextConfig } from "next"

const nextConfig: NextConfig = {
  // Leaderboard preview images are drawn on request and read these from disk.
  outputFileTracingIncludes: {
    "/leaderboard/[guildId]/og": ["./assets/fonts/**/*", "./public/otto-logo.png"],
  },
}

export default nextConfig
