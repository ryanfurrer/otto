import { describe, expect, test } from "vitest"

import { posthogOptions } from "./options"

describe("posthogOptions", () => {
  const options = posthogOptions("https://otto.example")

  test("is cookieless, with no stored IDs and no person profiles", () => {
    expect(options.cookieless_mode).toBe("always")
    expect(options.persistence).toBeUndefined()
    expect(options.person_profiles).toBe("never")
  })

  test("respects Do Not Track", () => {
    expect(options.respect_dnt).toBe(true)
  })

  test("goes through the proxy", () => {
    expect(options.api_host).toBe("/otto-relay")
  })
})
