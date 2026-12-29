import { getFunctionName, type FunctionReference } from "convex/server"

import type { DemoWorld } from "./world"
import type { Args, Ret } from "./types"

/**
 * Where fixtures register. One entry per backend function a page calls, keyed by the
 * function's name ("trackers:list"), and typed from the function itself: if a query's
 * arguments or result change, the fixture for it stops compiling.
 *
 *   query(api.trackers.list, ({ guildId }, world) => guild(world, guildId).trackers)
 *
 * - `query`: runs when a page asks, and again after any mutation (the world may have changed).
 * - `mutation`: changes the world (or nothing) and returns what the real one returns.
 *   A mutation with no fixture succeeds and returns nothing, so a button never breaks.
 * - `action`: like a query that runs once. An action with no fixture fails loudly.
 */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Handler = (args: any, world: DemoWorld) => unknown

export const queries = new Map<string, Handler>()
export const mutations = new Map<string, Handler>()
export const actions = new Map<string, Handler>()

function put(map: Map<string, Handler>, ref: FunctionReference<"query" | "mutation" | "action">, fn: Handler) {
  const name = getFunctionName(ref)
  if (map.has(name)) throw new Error(`Demo fixture for ${name} is defined twice.`)
  map.set(name, fn)
}

export function query<F extends FunctionReference<"query">>(ref: F, fn: (args: Args<F>, world: DemoWorld) => Ret<F>) {
  put(queries, ref, fn)
}

export function mutation<F extends FunctionReference<"mutation">>(
  ref: F,
  fn: (args: Args<F>, world: DemoWorld) => Ret<F>
) {
  put(mutations, ref, fn)
}

export function action<F extends FunctionReference<"action">>(ref: F, fn: (args: Args<F>, world: DemoWorld) => Ret<F>) {
  put(actions, ref, fn)
}

/** A problem with the demo itself (a missing fixture, an unknown server), named so it's easy to fix. */
export class DemoError extends Error {
  constructor(message: string) {
    super(`[demo] ${message}`)
    this.name = "DemoError"
  }
}

export type PageArgs = { numItems: number; cursor: string | null }

/** One page of a list, in the shape `usePaginatedQuery` reads. The cursor is just the offset. */
export function paginate<T>(items: T[], { numItems, cursor }: PageArgs) {
  const start = cursor ? Number(cursor) : 0
  const end = start + numItems
  return { page: items.slice(start, end), isDone: end >= items.length, continueCursor: String(end) }
}
