import fs from "node:fs"
import os from "node:os"
import path from "node:path"
import { fileURLToPath } from "node:url"

import { describe, expect, it } from "vitest"

import { DEMO_ROUTE_SKIPS, DEMO_ROUTES, deriveRoutes, routeForPage } from "./routes"

const WEB = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "..")

function tempApp(pages: string[]) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "otto-routes-"))
  for (const page of pages) {
    fs.mkdirSync(path.dirname(path.join(dir, page)), { recursive: true })
    fs.writeFileSync(path.join(dir, page), "export default function Page() { return null }\n")
  }
  return dir
}

describe("routeForPage", () => {
  it("turns a page file into a route, filling dynamic segments with demo values", () => {
    expect(routeForPage("app/page.tsx")).toBe("/")
    expect(routeForPage("app/terms/page.tsx")).toBe("/terms")
    expect(routeForPage("app/g/[guildId]/page.tsx")).toBe("/g/{guild}")
    expect(routeForPage("app/g/[guildId]/trackers/[trackerKey]/page.tsx")).toBe("/g/{guild}/trackers/kudos")
    expect(routeForPage("app\\hub\\[guildId]\\page.tsx")).toBe("/hub/{guild}")
  })

  it("leaves route groups out of the address, and ignores slots and private folders", () => {
    expect(routeForPage("app/(marketing)/pricing/page.tsx")).toBe("/pricing")
    expect(routeForPage("app/@modal/page.tsx")).toBeNull()
    expect(routeForPage("app/_components/page.tsx")).toBeNull()
  })

  it("says what to do about a dynamic segment it has no value for", () => {
    expect(() => routeForPage("app/g/[guildId]/members/[memberId]/page.tsx")).toThrow(/\[memberId\].*DEMO_PARAMS/)
  })
})

describe("deriveRoutes", () => {
  it("finds pages in the app folder, including a new one, and opens /staff as staff", () => {
    const dir = tempApp([
      "app/page.tsx",
      "app/g/[guildId]/things/page.tsx",
      "app/staff/page.tsx",
      "app/staff/new/page.tsx",
    ])
    const { routes } = deriveRoutes(dir)
    expect(routes).toEqual([
      { route: "/", page: "app/page.tsx" },
      { route: "/g/{guild}/things", page: "app/g/[guildId]/things/page.tsx" },
      { route: "/staff", page: "app/staff/page.tsx", scenario: "staff" },
      { route: "/staff/new", page: "app/staff/new/page.tsx", scenario: "staff" },
    ])
  })

  it("leaves out the pages on the skip list, and nothing else", () => {
    const dir = tempApp([
      "app/page.tsx",
      "app/manage/page.tsx",
      "app/discord/callback/page.tsx",
      "app/discord/other/page.tsx",
    ])
    const { routes, skipped } = deriveRoutes(dir)
    expect(routes.map((r) => r.route)).toEqual(["/", "/discord/other"])
    expect(skipped.sort()).toEqual(["app/discord/callback/page.tsx", "app/manage/page.tsx"])
  })

  it("ignores files that aren't pages", () => {
    const dir = tempApp(["app/page.tsx", "app/hub/[guildId]/og/route.tsx", "app/layout.tsx"])
    expect(deriveRoutes(dir).routes.map((r) => r.route)).toEqual(["/"])
  })
})

describe("the real app folder", () => {
  const pages = (dir: string): string[] =>
    fs.readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
      const full = path.join(dir, entry.name)
      if (entry.isDirectory()) return pages(full)
      return entry.name === "page.tsx" ? [path.relative(WEB, full).replaceAll("\\", "/")] : []
    })

  it("covers every page, or says why it doesn't", () => {
    const accounted = new Set([...DEMO_ROUTES.map((r) => r.page), ...DEMO_ROUTE_SKIPS.map((s) => s.page)])
    const missing = pages(path.join(WEB, "app")).filter((p) => !accounted.has(p))
    expect(missing).toEqual([])
  })

  it("only skips pages that exist, each with a reason", () => {
    for (const { page, why } of DEMO_ROUTE_SKIPS) {
      expect(fs.existsSync(path.join(WEB, page)), `${page} is on the skip list but doesn't exist`).toBe(true)
      expect(why.length).toBeGreaterThan(10)
    }
  })

  it("has one route per page, with no dynamic segment left unfilled", () => {
    expect(new Set(DEMO_ROUTES.map((r) => r.route)).size).toBe(DEMO_ROUTES.length)
    for (const { route, page } of DEMO_ROUTES) {
      expect(route, page).not.toMatch(/\[|\]/)
      expect(fs.existsSync(path.join(WEB, page)), `${route} points at ${page}, which doesn't exist`).toBe(true)
    }
    expect(DEMO_ROUTES.map((r) => r.route)).toEqual(
      expect.arrayContaining(["/", "/servers", "/g/{guild}/trackers/kudos", "/staff/limits"])
    )
  })
})
