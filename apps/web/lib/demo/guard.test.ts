import { describe, expect, it } from "vitest"

import { assertDemoModeAllowed, demoModeProblem, demoModeRequested } from "./guard"

describe("demo mode guard", () => {
  it("does nothing when the flag is off", () => {
    expect(demoModeRequested({})).toBe(false)
    expect(demoModeProblem({ NODE_ENV: "production", VERCEL_ENV: "production" })).toBeNull()
    expect(demoModeProblem({ NEXT_PUBLIC_DEMO_MODE: "0", NODE_ENV: "production" })).toBeNull()
  })

  it("allows local development", () => {
    expect(demoModeProblem({ NEXT_PUBLIC_DEMO_MODE: "1", NODE_ENV: "development" })).toBeNull()
    expect(demoModeProblem({ NEXT_PUBLIC_DEMO_MODE: "1" })).toBeNull()
  })

  it("refuses Vercel production always, and any Vercel build that isn't a marked preview", () => {
    expect(demoModeProblem({ NEXT_PUBLIC_DEMO_MODE: "1", VERCEL_ENV: "production", NODE_ENV: "production" })).toMatch(
      /Vercel/
    )
    expect(demoModeProblem({ NEXT_PUBLIC_DEMO_MODE: "1", VERCEL_ENV: "preview" })).toMatch(/Vercel/)
    expect(demoModeProblem({ NEXT_PUBLIC_DEMO_MODE: "1", VERCEL: "1" })).toMatch(/Vercel/)
    expect(
      demoModeProblem({ NEXT_PUBLIC_DEMO_MODE: "1", VERCEL_ENV: "production", NEXT_PUBLIC_DEMO_ALLOW_PRODUCTION: "1" })
    ).toMatch(/Vercel/)
    expect(
      demoModeProblem({ NEXT_PUBLIC_DEMO_MODE: "1", VERCEL: "1", NEXT_PUBLIC_DEMO_ALLOW_PRODUCTION: "1" })
    ).toMatch(/Vercel/)
  })

  it("allows a Vercel preview marked for demo data", () => {
    expect(
      demoModeProblem({
        NEXT_PUBLIC_DEMO_MODE: "1",
        NEXT_PUBLIC_DEMO_ALLOW_PRODUCTION: "1",
        VERCEL: "1",
        VERCEL_ENV: "preview",
        NODE_ENV: "production",
      })
    ).toBeNull()
  })

  it("refuses a production build or start, unless it's marked as a local check", () => {
    expect(demoModeProblem({ NEXT_PUBLIC_DEMO_MODE: "1", NODE_ENV: "production" })).toMatch(/production/)
    expect(
      demoModeProblem({ NEXT_PUBLIC_DEMO_MODE: "1", NODE_ENV: "production", NEXT_PUBLIC_DEMO_ALLOW_PRODUCTION: "0" })
    ).toMatch(/production/)
    expect(
      demoModeProblem({ NEXT_PUBLIC_DEMO_MODE: "1", NODE_ENV: "production", NEXT_PUBLIC_DEMO_ALLOW_PRODUCTION: "1" })
    ).toBeNull()
  })

  it("throws with the reason", () => {
    expect(() => assertDemoModeAllowed({ NEXT_PUBLIC_DEMO_MODE: "1", NODE_ENV: "production" })).toThrow(
      /Refusing to start/
    )
    expect(() => assertDemoModeAllowed({ NEXT_PUBLIC_DEMO_MODE: "1", NODE_ENV: "development" })).not.toThrow()
  })
})
