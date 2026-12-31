import * as React from "react"
import { useQuery_experimental as useQueryResult } from "convex/react"
import type { FunctionArgs } from "convex/server"
import { ConvexError } from "convex/values"
import { api } from "@repo/backend/convex/_generated/api"

import { reportError } from "@/lib/analytics"

/** Report a failed query. A `ConvexError` is an answer (a matchup that was just turned off), not a fault. */
function useReport(context: string, error: Error | undefined) {
  React.useEffect(() => {
    if (error && !(error instanceof ConvexError)) reportError(context, error)
  }, [context, error])
}

/** A server's matchups, for pages about trackers. If they can't load, the page goes on without them. */
export function useMatchups(guildId: string) {
  const result = useQueryResult({ query: api.matchups.list, args: { guildId } })
  useReport("Loading matchups failed", result.status === "error" ? result.error : undefined)
  if (result.status === "pending") return undefined
  return result.status === "error" ? [] : result.data
}

/** A matchup's board. `failed` instead of a page error, so people can still pick another board. */
export function useMatchupBoard(args: FunctionArgs<typeof api.leaderboards.matchup> | "skip") {
  const result = useQueryResult({ query: api.leaderboards.matchup, args })
  useReport("Loading a matchup's board failed", result.status === "error" ? result.error : undefined)
  return { board: result.status === "success" ? result.data : undefined, failed: result.status === "error" }
}
