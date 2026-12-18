import { afterEach, describe, expect, test, vi } from "vitest"

import { PROXY_PATH, posthogUiHost } from "./config"

describe("posthogUiHost", () => {
  test("US and EU cloud", () => {
    expect(posthogUiHost("https://us.i.posthog.com")).toBe("https://us.posthog.com")
    expect(posthogUiHost("https://eu.i.posthog.com/")).toBe("https://eu.posthog.com")
  })

  test("self-hosted is its own app", () => {
    expect(posthogUiHost("https://ph.example.com/")).toBe("https://ph.example.com")
  })
})

/** next.config.ts reads the env vars when it loads, so each case loads a fresh copy. */
async function loadNextConfig(env: Record<string, string>) {
  vi.resetModules()
  for (const [key, value] of Object.entries(env)) vi.stubEnv(key, value)
  const { default: config } = await import("../../next.config")
  const rewrites = (await config.rewrites?.()) as { source: string; destination: string }[]
  return { config, rewrites }
}

describe("the PostHog proxy in next.config.ts", () => {
  afterEach(() => vi.unstubAllEnvs())

  test("is off without the key", async () => {
    const { config, rewrites } = await loadNextConfig({
      NEXT_PUBLIC_POSTHOG_PROJECT_TOKEN: "",
      NEXT_PUBLIC_POSTHOG_HOST: "https://us.i.posthog.com",
    })
    expect(rewrites).toEqual([])
    expect(config.skipTrailingSlashRedirect).toBe(false)
  })

  test("goes to the US cloud when no host is set", async () => {
    const { config, rewrites } = await loadNextConfig({
      NEXT_PUBLIC_POSTHOG_PROJECT_TOKEN: "phc_test",
      NEXT_PUBLIC_POSTHOG_HOST: "",
    })
    expect(config.skipTrailingSlashRedirect).toBe(true)
    expect(rewrites).toEqual([
      { source: `${PROXY_PATH}/static/:path*`, destination: "https://us-assets.i.posthog.com/static/:path*" },
      { source: `${PROXY_PATH}/array/:path*`, destination: "https://us-assets.i.posthog.com/array/:path*" },
      { source: `${PROXY_PATH}/:path*`, destination: "https://us.i.posthog.com/:path*" },
    ])
  })

  test("the host env var picks another region", async () => {
    const { config, rewrites } = await loadNextConfig({
      NEXT_PUBLIC_POSTHOG_PROJECT_TOKEN: "phc_test",
      NEXT_PUBLIC_POSTHOG_HOST: "https://eu.i.posthog.com",
    })
    expect(config.skipTrailingSlashRedirect).toBe(true)
    expect(rewrites).toEqual([
      { source: `${PROXY_PATH}/static/:path*`, destination: "https://eu-assets.i.posthog.com/static/:path*" },
      { source: `${PROXY_PATH}/array/:path*`, destination: "https://eu-assets.i.posthog.com/array/:path*" },
      { source: `${PROXY_PATH}/:path*`, destination: "https://eu.i.posthog.com/:path*" },
    ])
  })
})
