import type { BeforeSendFn } from "posthog-js"
import { describe, expect, test } from "vitest"

import { posthogOptions } from "./options"

describe("posthogOptions", () => {
  const options = posthogOptions("https://otto.example")

  test("is cookieless, with no stored IDs and no person profiles", () => {
    expect(options.cookieless_mode).toBe("always")
    expect(options.persistence).toBeUndefined()
    expect(options.person_profiles).toBe("never")
  })

  test("never records sessions, clicks or heatmaps", () => {
    expect(options.disable_session_recording).toBe(true)
    expect(options.autocapture).toBe(false)
    expect(options.capture_heatmaps).toBe(false)
    expect(options.capture_dead_clicks).toBe(false)
  })

  test("respects Do Not Track", () => {
    expect(options.respect_dnt).toBe(true)
  })

  test("goes through the proxy", () => {
    expect(options.api_host).toBe("/otto-relay")
  })

  test("cleans error reports before they're sent", () => {
    const beforeSend = options.before_send as BeforeSendFn
    const sent = beforeSend({
      uuid: "1",
      event: "$exception",
      properties: {
        $current_url: "https://otto.example/g/123456789012345678/trackers/kudos?code=abc",
        context: "Couldn't refresh saved images",
        $exception_list: [{ type: "Error", value: 'No image for "Maya" in 123456789012345678' }],
      },
    })
    expect(JSON.stringify(sent)).not.toMatch(/Maya|123456789012345678|kudos|abc/)
    expect(sent?.properties).toMatchObject({ app: "website", context: "Couldn't refresh saved images" })
  })
})
