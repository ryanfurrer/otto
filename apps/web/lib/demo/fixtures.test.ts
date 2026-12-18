import fs from "node:fs"
import path from "node:path"
import { fileURLToPath } from "node:url"

import { api } from "@repo/backend/convex/_generated/api"
import { makeFunctionReference } from "convex/server"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

import { createDemoBackend } from "./client"
import { DEMO_IDS, DEMO_SCENARIO_NAMES } from "./ids"
import { actions, mutations, queries } from "./registry"
import { DEMO_ROUTES } from "./routes"
import { createWorld } from "./world"
import "./fixtures"
import "./fixtures-staff"

const WEB = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "..")

/**
 * Backend functions the pages call that need no fixture, and why. Everything else a page
 * calls must have one in `fixtures.ts`, so a new query without a fixture fails here, in CI,
 * and not as a broken screenshot.
 */
const SIGN_IN_ONLY = [
  // The auth provider runs these over HTTP, and demo mode is always signed in or out from the start.
  "auth:refreshSession",
  "auth:signOut",
]
/** Mutations that do nothing in the demo: the page works the same, and nothing on screen depends on them. */
const MUTATIONS_THAT_DO_NOTHING = [
  "agent:close",
  "agent:markSaved",
  "agent:reply",
  "guildData:restoreData",
  "staff:remove",
  "staff:retryFeedback",
  "staff:setAiBudget",
  "staff:setAiChoice",
  "staff:setLimit",
  "staff:setRole",
]
/** Actions that need no fixture: the pages call them for a side effect and show nothing from the answer. */
const ACTIONS_THAT_DO_NOTHING = ["autoSummaries:runNow", "guildData:removeOtto"]

function sourceFiles(dir: string): string[] {
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const full = path.join(dir, entry.name)
    if (entry.isDirectory())
      return entry.name === "node_modules" || entry.name === ".next" || full.endsWith(path.join("lib", "demo"))
        ? []
        : sourceFiles(full)
    return /\.(ts|tsx)$/.test(entry.name) && !/\.test\./.test(entry.name) ? [full] : []
  })
}

/** Every backend function the dashboard's code refers to, as "module:name". */
function usedFunctions() {
  const used = new Set<string>()
  for (const dir of ["app", "components", "lib", "hooks"]) {
    for (const file of sourceFiles(path.join(WEB, dir))) {
      for (const [, module, name] of fs.readFileSync(file, "utf8").matchAll(/\bapi\.([a-zA-Z]+)\.([a-zA-Z]+)\b/g))
        used.add(`${module}:${name}`)
    }
  }
  return [...used].sort()
}

describe("fixtures cover what the pages call", () => {
  it("has a fixture for every backend function a page uses", () => {
    const missing = usedFunctions().filter(
      (name) =>
        !queries.has(name) &&
        !mutations.has(name) &&
        !actions.has(name) &&
        ![...SIGN_IN_ONLY, ...MUTATIONS_THAT_DO_NOTHING, ...ACTIONS_THAT_DO_NOTHING].includes(name)
    )
    expect(missing, `Add fixtures in apps/web/lib/demo/fixtures.ts for: ${missing.join(", ")}`).toEqual([])
  })

  it("doesn't keep fixtures or exceptions for functions no page uses", () => {
    const used = new Set(usedFunctions())
    const stale = [
      ...queries.keys(),
      ...mutations.keys(),
      ...actions.keys(),
      ...MUTATIONS_THAT_DO_NOTHING,
      ...ACTIONS_THAT_DO_NOTHING,
      ...SIGN_IN_ONLY,
    ].filter((name) => !used.has(name))
    // The leaderboard preview is called from the server and only has a fixture for its type.
    expect(stale.filter((n) => n !== "leaderboards:preview")).toEqual([])
  })

  it("lists every page it covers, and each one exists", () => {
    for (const { route, page } of DEMO_ROUTES) {
      expect(fs.existsSync(path.join(WEB, page)), `${route} points at ${page}, which doesn't exist`).toBe(true)
    }
    expect(new Set(DEMO_ROUTES.map((r) => r.route)).size).toBe(DEMO_ROUTES.length)
  })

  it("covers every dashboard page", () => {
    const covered = new Set(DEMO_ROUTES.map((r) => r.page))
    // The brand guide pages don't read data, and these two only redirect or finish a sign-in.
    const skipped = (page: string) =>
      page.startsWith("app/brand/") || ["app/manage/page.tsx", "app/discord/callback/page.tsx"].includes(page)
    const pages = sourceFiles(path.join(WEB, "app"))
      .map((f) => path.relative(WEB, f).replaceAll("\\", "/"))
      .filter((f) => f.endsWith("/page.tsx") && !skipped(f))
    const uncovered = pages.filter((p) => !covered.has(p))
    expect(uncovered, `Add these pages to DEMO_ROUTES in lib/demo/routes.ts: ${uncovered.join(", ")}`).toEqual([])
  })
})

describe("every scenario", () => {
  /** The queries a server's pages ask with just its id. */
  const SERVER_QUERIES = [
    "guilds:getSettings",
    "guilds:overview",
    "guilds:listLimits",
    "guilds:permissionNotices",
    "trackers:list",
    "streams:list",
    "autoSummaries:list",
    "replies:list",
    "postFailures:list",
    "backfill:latest",
    "backfill:allowance",
    "guildData:pendingDeletion",
    "agent:current",
  ]

  for (const scenario of DEMO_SCENARIO_NAMES) {
    it(`${scenario} answers every query a server page asks, for every server`, () => {
      const world = createWorld(scenario)
      for (const guild of world.guilds) {
        for (const name of SERVER_QUERIES) {
          const run = queries.get(name)
          expect(run, `${name} has a fixture`).toBeDefined()
          // Results are plain data, so they can be compared and cached.
          expect(
            () => JSON.stringify(run!({ guildId: guild.guildId }, world)),
            `${name} in ${guild.name}`
          ).not.toThrow()
        }
      }
    })
  }

  it("empty has no trackers, and problems shows the banner", () => {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const run = (scenario: Parameters<typeof createWorld>[0], name: string, args: object): any =>
      queries.get(name)!(args, createWorld(scenario))
    const guildId = DEMO_IDS.guild
    expect(run("default", "trackers:list", { guildId }).length).toBeGreaterThan(0)
    expect(run("empty", "trackers:list", { guildId })).toEqual([])
    expect(run("default", "guilds:permissionNotices", { guildId })).toEqual([])
    expect(run("problems", "guilds:permissionNotices", { guildId }).length).toBeGreaterThan(0)
    expect(run("problems", "notifications:unreadCount", {})).toBeGreaterThan(0)
    expect(run("empty", "notifications:unreadCount", {})).toBe(0)
    expect(run("signed-out", "users:me", {})).toBeNull()
    expect(run("staff", "staff:status", {})).not.toBeNull()
    expect(run("default", "staff:status", {})).toBeNull()
    expect(run("staff-empty", "staff:status", {})).not.toBeNull()
    expect(run("staff", "staff:notUsefulQueue", {}).items.length).toBeGreaterThan(0)
    expect(run("staff-empty", "staff:notUsefulQueue", {}).items).toEqual([])
  })

  it("has no real-looking emails or links in the data", () => {
    const text = JSON.stringify(DEMO_SCENARIO_NAMES.map((s) => createWorld(s)))
    const emails = text.match(/[\w.+-]+@[\w-]+\.[\w.-]+/g) ?? []
    expect(emails.filter((e) => !e.endsWith("@demo.invalid"))).toEqual([])
  })
})

describe("the demo client", () => {
  beforeEach(() => {
    vi.stubGlobal("window", {
      location: { search: "?demo=default" },
      sessionStorage: { getItem: () => null, setItem: () => {} },
    })
    vi.spyOn(console, "info").mockImplementation(() => {})
    vi.spyOn(console, "error").mockImplementation(() => {})
  })
  afterEach(() => {
    vi.unstubAllGlobals()
    vi.restoreAllMocks()
  })

  it("answers a query from its fixture", async () => {
    const { client } = createDemoBackend()
    const trackers = await client.query(api.trackers.list, { guildId: DEMO_IDS.guild })
    expect(trackers.map((t) => t.name)).toContain("Kudos")
  })

  it("fails loudly for a query with no fixture, naming it", async () => {
    const { client } = createDemoBackend()
    const nothing = makeFunctionReference<"query">("nothing:here")
    await expect(client.query(nothing, {})).rejects.toThrow(/No fixture for the query nothing:here/)
  })

  it("fails loudly for an unknown server, naming the real ones", async () => {
    const { client } = createDemoBackend()
    await expect(client.query(api.trackers.list, { guildId: "42" })).rejects.toThrow(/No demo server with id 42/)
  })

  it("keeps a mutation's change for the next query", async () => {
    const { client } = createDemoBackend()
    const before = await client.query(api.notifications.unreadCount, {})
    expect(before).toBeGreaterThan(0)
    await client.mutation(api.notifications.markAllRead, {})
    expect(await client.query(api.notifications.unreadCount, {})).toBe(0)
  })

  it("lets a mutation with no fixture succeed, and an action with no fixture fail", async () => {
    const { client } = createDemoBackend()
    vi.spyOn(console, "debug").mockImplementation(() => {})
    await expect(
      client.mutation(api.agent.close, { guildId: DEMO_IDS.guild, conversationId: "x" as never })
    ).resolves.toBeUndefined()
    await expect(client.action(makeFunctionReference<"action">("nothing:here"), {})).rejects.toThrow(
      /No fixture for the action/
    )
  })

  it("starts signed out in the signed-out scenario", () => {
    vi.stubGlobal("window", {
      location: { search: "?demo=signed-out" },
      sessionStorage: { getItem: () => null, setItem: () => {} },
    })
    const { storage } = createDemoBackend()
    expect(storage.getItem("__convexAuthJWT_httpsdemoinvalid")).toBeNull()
    vi.stubGlobal("window", { location: { search: "" }, sessionStorage: { getItem: () => null, setItem: () => {} } })
    expect(createDemoBackend().storage.getItem("__convexAuthJWT_httpsdemoinvalid")).toBe("demo-token")
  })
})
