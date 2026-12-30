import type { ConvexReactClient } from "convex/react"
import { getFunctionName, type FunctionReference } from "convex/server"

import "./fixtures"
import "./fixtures-staff"
import "./fixtures-scaffolded"
import { DEMO_SCENARIO_NAMES, type DemoScenario } from "./ids"
import { actions, DemoError, mutations, queries } from "./registry"
import { createWorld, type DemoWorld } from "./world"

/**
 * A stand-in for `ConvexReactClient` that never opens a connection. It implements the part
 * of the client the hooks call (`watchQuery`, `mutation`, `action`, `query`, the auth
 * setters and connection state), and answers from the fixtures in `fixtures.ts`.
 *
 * - Queries answer on the next tick, like a fast network, then again after any mutation.
 *   `window.__ottoDemo.setDelay(1500)` makes new ones take that many milliseconds.
 * - A query with no fixture fails loudly: it throws an error naming the function, which
 *   shows in the page (Next's error overlay) and the console.
 * - A mutation with no fixture succeeds and does nothing. An action with no fixture fails.
 */

const DEMO_URL = "https://demo.invalid"
const STORAGE_KEY = "otto-demo-scenario"

type Entry = { value: unknown } | { error: Error }
type Listener = () => void

/** Which scenario to show: `?demo=` in the address, else the one this tab last used, else the default. */
export function readScenario(): DemoScenario {
  if (typeof window === "undefined") return "default"
  const fromUrl = new URLSearchParams(window.location.search).get("demo")
  let asked = fromUrl
  if (!asked) {
    try {
      asked = window.sessionStorage.getItem(STORAGE_KEY)
    } catch {
      // Storage can be off. The default is fine.
    }
  }
  if (!asked) return "default"
  if (!(DEMO_SCENARIO_NAMES as string[]).includes(asked)) {
    console.error(
      `[demo] Unknown scenario "${asked}". Use one of: ${DEMO_SCENARIO_NAMES.join(", ")}. Showing the default.`
    )
    return "default"
  }
  if (fromUrl) {
    try {
      window.sessionStorage.setItem(STORAGE_KEY, asked)
    } catch {
      // Same.
    }
  }
  return asked as DemoScenario
}

class DemoBackend {
  world: DemoWorld
  /** How long queries take to answer. Raise it to see how a page loads on a slow connection. */
  delay = 0
  private cache = new Map<string, Entry>()
  private pending = new Set<string>()
  private listeners = new Map<string, Set<Listener>>()
  private handlers = new Map<string, { name: string; args: unknown }>()

  constructor(scenario: DemoScenario) {
    this.world = createWorld(scenario)
  }

  private key(name: string, args: unknown) {
    return `${name}:${JSON.stringify(args ?? {})}`
  }

  private compute(name: string, args: unknown): Entry {
    const handler = queries.get(name)
    if (!handler) {
      const error = new DemoError(
        `No fixture for the query ${name}. Add one in apps/web/lib/demo/fixtures.ts with query(api.${name.replace(":", ".")}, ...).`
      )
      console.error(error.message)
      return { error }
    }
    try {
      return { value: handler(args ?? {}, this.world) }
    } catch (error) {
      if (error instanceof DemoError) console.error(error.message)
      return { error: error instanceof Error ? error : new Error(String(error)) }
    }
  }

  private notify(key: string) {
    this.listeners.get(key)?.forEach((listener) => listener())
  }

  watchQuery(query: FunctionReference<"query">, args: unknown) {
    const name = getFunctionName(query)
    const key = this.key(name, args)
    this.handlers.set(key, { name, args })
    return {
      onUpdate: (callback: Listener) => {
        const set = this.listeners.get(key) ?? new Set()
        set.add(callback)
        this.listeners.set(key, set)
        return () => {
          set.delete(callback)
          if (set.size === 0) this.listeners.delete(key)
        }
      },
      localQueryResult: () => {
        const entry = this.cache.get(key)
        if (entry) {
          if ("error" in entry) throw entry.error
          return entry.value
        }
        // On the server there's nobody to answer later.
        if (typeof window === "undefined") return undefined
        if (!this.pending.has(key)) {
          this.pending.add(key)
          setTimeout(() => {
            this.pending.delete(key)
            this.cache.set(key, this.compute(name, args))
            this.notify(key)
          }, this.delay)
        }
        return undefined
      },
      localQueryLogs: () => undefined,
      journal: () => undefined,
    }
  }

  /** Run every query a page is watching again, and tell the ones whose answer changed. */
  private refresh() {
    for (const key of [...this.cache.keys()]) {
      if (!this.listeners.has(key)) {
        this.cache.delete(key)
        continue
      }
      const { name, args } = this.handlers.get(key)!
      const next = this.compute(name, args)
      const before = this.cache.get(key)
      if (before && "value" in before && "value" in next && JSON.stringify(before.value) === JSON.stringify(next.value))
        continue
      this.cache.set(key, next)
      this.notify(key)
    }
  }

  async mutation(ref: FunctionReference<"mutation">, args: unknown) {
    const name = getFunctionName(ref)
    const handler = mutations.get(name)
    if (!handler) {
      console.debug(`[demo] ${name} has no fixture, so it did nothing.`)
      return undefined
    }
    const result = handler(args ?? {}, this.world)
    this.refresh()
    return result
  }

  async action(ref: FunctionReference<"action">, args: unknown) {
    const name = getFunctionName(ref)
    const handler = actions.get(name)
    if (!handler) {
      const error = new DemoError(
        `No fixture for the action ${name}. Add one in apps/web/lib/demo/fixtures.ts with action(api.${name.replace(":", ".")}, ...).`
      )
      console.error(error.message)
      throw error
    }
    const result = handler(args ?? {}, this.world)
    this.refresh()
    return result
  }

  /** Start over with another scenario, without reloading. Exposed as `window.__ottoDemo.setScenario`. */
  setScenario(scenario: DemoScenario) {
    this.world = createWorld(scenario)
    this.cache.clear()
    for (const key of this.listeners.keys()) {
      const { name, args } = this.handlers.get(key)!
      this.cache.set(key, this.compute(name, args))
      this.notify(key)
    }
  }
}

/** The token storage `ConvexAuthProvider` reads. Signed in (or not) from the first look, and gone on reload. */
function demoStorage(signedIn: boolean) {
  const suffix = DEMO_URL.replace(/[^a-zA-Z0-9]/g, "")
  const store: Record<string, string> = signedIn
    ? { [`__convexAuthJWT_${suffix}`]: "demo-token", [`__convexAuthRefreshToken_${suffix}`]: "demo-refresh-token" }
    : {}
  return {
    getItem: (key: string) => store[key] ?? null,
    setItem: (key: string, value: string) => void (store[key] = value),
    removeItem: (key: string) => void delete store[key],
  }
}

const noop = () => {}

/** The demo client and the token storage that signs it in, for `Providers`. */
export function createDemoBackend() {
  const backend = new DemoBackend(readScenario())
  const connection = {
    hasInflightRequests: false,
    isWebSocketConnected: true,
    timeOfOldestInflightRequest: null,
    hasEverConnected: true,
    connectionCount: 1,
    connectionRetries: 0,
    inflightMutations: 0,
    inflightActions: 0,
  }
  const client = {
    url: DEMO_URL,
    logger: { logVerbose: noop, log: noop, warn: noop, error: noop },
    watchQuery: (query: FunctionReference<"query">, args: unknown) => backend.watchQuery(query, args),
    query: async (query: FunctionReference<"query">, args: unknown) => {
      const watch = backend.watchQuery(query, args)
      const entry = watch.localQueryResult()
      if (entry !== undefined) return entry
      return new Promise((resolve, reject) => {
        const stop = watch.onUpdate(() => {
          stop()
          try {
            resolve(watch.localQueryResult())
          } catch (error) {
            reject(error)
          }
        })
      })
    },
    mutation: (ref: FunctionReference<"mutation">, args: unknown) => backend.mutation(ref, args),
    action: (ref: FunctionReference<"action">, args: unknown) => backend.action(ref, args),
    prewarmQuery: noop,
    setAuth: (_fetchToken: unknown, onChange?: (isAuthenticated: boolean) => void) => {
      queueMicrotask(() => onChange?.(true))
    },
    clearAuth: noop,
    connectionState: () => connection,
    subscribeToConnectionState: () => noop,
    close: async () => {},
  } as unknown as ConvexReactClient

  if (typeof window !== "undefined") {
    ;(window as unknown as { __ottoDemo?: unknown }).__ottoDemo = {
      scenario: backend.world.scenario,
      world: () => backend.world,
      setScenario: (scenario: DemoScenario) => backend.setScenario(scenario),
      setDelay: (ms: number) => void (backend.delay = ms),
    }
    console.info(`[demo] Demo mode: made-up data, scenario "${backend.world.scenario}". Nothing here is real.`)
  }

  return { client, storage: demoStorage(backend.world.signedIn) }
}
