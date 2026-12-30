import { describe, expect, test } from "vitest"

import { sanitizeEventProperties, sanitizePath, sanitizeUrl } from "./sanitize"

const SITE = "https://otto.example"

describe("sanitizePath", () => {
  test("names server pages by their route", () => {
    expect(sanitizePath("/g/123456789012345678")).toBe("/g/[guildId]")
    expect(sanitizePath("/g/123456789012345678/trackers")).toBe("/g/[guildId]/trackers")
    expect(sanitizePath("/hub/123456789012345678")).toBe("/hub/[guildId]")
  })

  test("hides a tracker's key, which a manager names", () => {
    expect(sanitizePath("/g/1234567890123456789/trackers/hello%20world")).toBe("/g/[guildId]/trackers/[trackerKey]")
    expect(sanitizePath("/g/1234567890123456789/trackers/newbies")).toBe("/g/[guildId]/trackers/[trackerKey]")
    expect(sanitizePath("/g/1234567890123456789/trackers/new")).toBe("/g/[guildId]/trackers/new")
  })

  test("drops the query string and hash", () => {
    expect(sanitizePath("/discord/callback?code=secret&guild_id=1")).toBe("/discord/callback")
    expect(sanitizePath("/g/123456789012345678/settings#ai-answers")).toBe("/g/[guildId]/settings")
  })

  test("hides a Discord id anywhere else", () => {
    expect(sanitizePath("/me/123456789012345678/x")).toBe("/me/[id]/x")
  })

  test("leaves plain pages alone", () => {
    expect(sanitizePath("/")).toBe("/")
    expect(sanitizePath("/servers")).toBe("/servers")
    expect(sanitizePath("/staff/usage")).toBe("/staff/usage")
  })
})

describe("sanitizeUrl", () => {
  test("keeps this site's origin with a clean path", () => {
    expect(sanitizeUrl(`${SITE}/g/123456789012345678/streams?new=1`, SITE)).toBe(`${SITE}/g/[guildId]/streams`)
  })

  test("keeps only the origin of another site", () => {
    expect(sanitizeUrl("https://discord.com/channels/1/2?x=y", SITE)).toBe("https://discord.com")
  })

  test("drops what isn't a URL", () => {
    expect(sanitizeUrl("$direct", SITE)).toBeNull()
  })
})

describe("sanitizeEventProperties", () => {
  test("cleans URLs, paths and person properties, and drops the page title", () => {
    const event = {
      properties: {
        $current_url: `${SITE}/hub/123456789012345678?ref=x`,
        $pathname: "/hub/123456789012345678",
        $referrer: "https://www.google.com/search?q=my+server",
        title: "My Secret Server",
        $set_once: { $initial_current_url: `${SITE}/g/123456789012345678` },
        kind: "reaction",
      },
      $set: { $initial_pathname: "/g/123456789012345678/audit" },
    }
    sanitizeEventProperties(event, SITE)
    expect(event.properties).toEqual({
      $current_url: `${SITE}/hub/[guildId]`,
      $pathname: "/hub/[guildId]",
      $referrer: "https://www.google.com",
      $set_once: { $initial_current_url: `${SITE}/g/[guildId]` },
      kind: "reaction",
    })
    expect(event.$set).toEqual({ $initial_pathname: "/g/[guildId]/audit" })
  })
})
