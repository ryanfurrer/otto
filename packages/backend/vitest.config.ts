import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    // Convex functions run in a V8 isolate, not Node. This is the closest match.
    environment: "edge-runtime",
    server: { deps: { inline: ["convex-test"] } },
    include: ["convex/**/*.test.ts"],
    // Convex Auth checks a token's issuer against the deployment URL.
    env: { CONVEX_CLOUD_URL: "https://test.convex.cloud" },
  },
});
