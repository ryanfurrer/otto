import { describe, expect, test } from "vitest"

import { brandTabFor } from "./pages"

describe("brandTabFor", () => {
  test("picks the tab for each top page", () => {
    expect(brandTabFor("/brand")).toBe("/brand")
    expect(brandTabFor("/brand/assets")).toBe("/brand/assets")
    expect(brandTabFor("/brand/design-system")).toBe("/brand/design-system")
  })

  test("keeps the parent tab on a nested page", () => {
    expect(brandTabFor("/brand/design-system/list-rows")).toBe("/brand/design-system")
    expect(brandTabFor("/brand/assets/logos/dark")).toBe("/brand/assets")
  })

  test("doesn't match a tab by prefix alone", () => {
    expect(brandTabFor("/brand/design-systems")).toBe("/brand")
    expect(brandTabFor("/brand/assetsx")).toBe("/brand")
  })

  test("falls back to the brand guide", () => {
    expect(brandTabFor("/brand/unknown")).toBe("/brand")
    expect(brandTabFor("/")).toBe("/brand")
  })
})
