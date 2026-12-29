import { readFileSync } from "node:fs"
import { fileURLToPath } from "node:url"
import { describe, expect, test } from "vitest"

import { EVENT_NAMES } from "./events"

describe("the event list", () => {
  test("names are snake_case noun_verb", () => {
    for (const name of EVENT_NAMES) expect(name).toMatch(/^[a-z]+(_[a-z]+)+$/)
  })

  test("docs/analytics.md lists every event", () => {
    const docs = readFileSync(fileURLToPath(new URL("../../../../docs/analytics.md", import.meta.url)), "utf8")
    const missing = EVENT_NAMES.filter((name) => !docs.includes(`\`${name}\``))
    expect(missing).toEqual([])
  })
})
