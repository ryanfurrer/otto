import path from "node:path"
import { fileURLToPath } from "node:url"

import { api } from "@repo/backend/convex/_generated/api"
import { makeFunctionReference } from "convex/server"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

import { createDemoBackend } from "./client"
import {
  NEEDS_NO_FIXTURE,
  MUTATIONS_THAT_DO_NOTHING,
  ACTIONS_THAT_DO_NOTHING,
  SIGN_IN_ONLY,
  usedFunctions,
} from "./coverage"
import { DEMO_IDS, DEMO_SCENARIO_NAMES } from "./ids"
import { actions, mutations, queries } from "./registry"
import { createWorld } from "./world"
import "./fixtures"
import "./fixtures-staff"
import "./fixtures-scaffolded"

const WEB = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "..")

describe("fixtures cover what the pages call", () => {
  it("has a fixture for every backend function a page uses", () => {
    const missing = usedFunctions(WEB).filter(
      (name) => !queries.has(name) && !mutations.has(name) && !actions.has(name) && !NEEDS_NO_FIXTURE.includes(name)
    )
    expect(
      missing,
      `Run pnpm demo:scaffold, or add fixtures in apps/web/lib/demo/fixtures.ts, for: ${missing.join(", ")}`
    ).toEqual([])
  })

  it("doesn't keep fixtures or exceptions for functions no page uses", () => {
    const used = new Set(usedFunctions(WEB))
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
