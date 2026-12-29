import fs from "node:fs"
import path from "node:path"
import { fileURLToPath } from "node:url"

/**
 * The pages demo mode covers, found from the app folder: every `page.tsx` under `apps/web/app`,
 * with its dynamic segments filled with demo values. Nothing here is kept by hand except
 * what a page can't tell us (`DEMO_PARAMS`, `DEMO_ROUTE_SKIPS`, `DEMO_ROUTE_SCENARIOS`).
 *
 * `fixtures.test.ts` and `routes.test.ts` check the list, and `pnpm shots --check` opens every
 * route in a browser and fails on any error. Only node imports, so `scripts/shots.mjs` reads it too.
 *
 * `{guild}` is the id of "Demo Server" (see ids.ts).
 */
export type DemoRoute = { route: string; page: string; scenario?: string }

/** What each dynamic segment is filled with. A new `[something]` folder needs a line here. */
export const DEMO_PARAMS: Record<string, string> = {
  guildId: "{guild}",
  trackerKey: "kudos",
}

/** Pages `pnpm shots --check` can't open, and why. Each must be a real page. */
export const DEMO_ROUTE_SKIPS: { page: string; why: string }[] = [
  { page: "app/manage/page.tsx", why: "It only redirects: to the server someone last managed, or to /servers." },
  {
    page: "app/brand/design-system/page.tsx",
    why: "It shows skeletons and spinners on purpose, as examples, so it never looks finished loading.",
  },
  {
    page: "app/discord/callback/page.tsx",
    why: "It finishes a Discord sign-in, and does nothing without the state and code Discord sends back.",
  },
]

/** Routes that start with a prefix are opened with this demo scenario, so the right person is signed in. */
export const DEMO_ROUTE_SCENARIOS: { prefix: string; scenario: string }[] = [{ prefix: "/staff", scenario: "staff" }]

const WEB_DIR = fileURLToPath(new URL("../..", import.meta.url))

/** `app/g/[guildId]/page.tsx` becomes `/g/{guild}`. Null for a page that isn't a route of its own (a slot, a private folder). */
export function routeForPage(page: string): string | null {
  const segments = page
    .replaceAll("\\", "/")
    .replace(/^app\//, "")
    .replace(/(^|\/)page\.(tsx|ts|jsx|js)$/, "")
    .split("/")
    .filter(Boolean)
  const parts: string[] = []
  for (const segment of segments) {
    // Route groups (group) add nothing to the address. Slots and private folders aren't routes.
    if (/^\(.*\)$/.test(segment)) continue
    if (segment.startsWith("@") || segment.startsWith("_")) return null
    const dynamic = /^\[{1,2}(?:\.\.\.)?([^\]]+)\]{1,2}$/.exec(segment)
    if (!dynamic) {
      parts.push(segment)
      continue
    }
    const value = DEMO_PARAMS[dynamic[1]]
    if (!value) {
      throw new Error(
        `${page} has a dynamic segment [${dynamic[1]}] with no demo value. Add it to DEMO_PARAMS in apps/web/lib/demo/routes.ts.`
      )
    }
    parts.push(value)
  }
  return `/${parts.join("/")}`
}

function pageFiles(dir: string, root = dir): string[] {
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const full = path.join(dir, entry.name)
    if (entry.isDirectory()) return entry.name === "node_modules" ? [] : pageFiles(full, root)
    return /^page\.(tsx|ts|jsx|js)$/.test(entry.name) ? [`app/${path.relative(root, full).replaceAll("\\", "/")}`] : []
  })
}

/** Every page under `<webDir>/app`, as the route to open it with (and the demo scenario it needs), and the pages left out. */
export function deriveRoutes(webDir: string = WEB_DIR) {
  const skipped = new Set(DEMO_ROUTE_SKIPS.map((s) => s.page))
  const routes: DemoRoute[] = []
  const left: string[] = []
  for (const page of pageFiles(path.join(webDir, "app")).sort()) {
    if (skipped.has(page)) {
      left.push(page)
      continue
    }
    const route = routeForPage(page)
    if (route === null) continue
    const scenario = DEMO_ROUTE_SCENARIOS.find((s) => route === s.prefix || route.startsWith(`${s.prefix}/`))?.scenario
    routes.push({ route, page, ...(scenario ? { scenario } : {}) })
  }
  routes.sort((a, b) => a.route.localeCompare(b.route))
  return { routes, skipped: left }
}

export const DEMO_ROUTES: DemoRoute[] = deriveRoutes().routes
