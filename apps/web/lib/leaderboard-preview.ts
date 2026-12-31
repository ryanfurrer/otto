import { fetchQuery } from "convex/nextjs"
import { api } from "@repo/backend/convex/_generated/api"
import type { FunctionReturnType } from "convex/server"

import { DEMO_MODE } from "@/lib/demo/enabled"
import { reportServerError } from "@/lib/report-server-error"

export type LeaderboardPreview = NonNullable<FunctionReturnType<typeof api.leaderboards.preview>>

/** How often a leaderboard's preview image changes, at most. */
export const PREVIEW_REFRESH_SECONDS = 5 * 60

const MEDALS = ["🥇", "🥈", "🥉"]

/** The preview data for a shared link, or null if the server is unknown or Convex is unreachable. */
export async function getLeaderboardPreview(
  guildId: string,
  tracker?: string,
  period?: string
): Promise<LeaderboardPreview | null> {
  // Demo mode has no Convex deployment to ask, so links get no preview.
  if (DEMO_MODE) return null
  try {
    return await fetchQuery(api.leaderboards.preview, { guildId, tracker, period })
  } catch (error) {
    await reportServerError("Couldn't load the leaderboard preview", error)
    return null
  }
}

/** A tracker's name led by its emoji. Custom Discord emoji can't show in text, so they're left out. */
export function trackerText(t: { name: string; emojiDisplay: string }) {
  return t.emojiDisplay.startsWith("<") ? t.name : `${t.emojiDisplay} ${t.name}`
}

/** "🙌 Kudos (All time): 🥇 Maya (42), 🥈 Jordan (37), 🥉 Sam (29)" */
export function previewDescription(board: NonNullable<Extract<LeaderboardPreview, { board: unknown }>["board"]>) {
  const heading = `${trackerText(board.tracker)} (${board.label})`
  if (board.sides) return `${heading}: ${board.sides.map((side) => `${trackerText(side)} ${side.total}`).join(" vs ")}`
  if (board.entries.length === 0) return `${heading}: nobody yet.`
  const top = board.entries.map((e) => `${MEDALS[e.rank - 1] ?? `${e.rank}.`} ${e.displayName} (${e.count})`)
  return `${heading}: ${top.join(", ")}`
}
