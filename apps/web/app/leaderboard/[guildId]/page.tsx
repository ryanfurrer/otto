import type { Metadata } from "next"

import {
  getLeaderboardPreview,
  previewDescription,
  PREVIEW_REFRESH_SECONDS,
  trackerText,
} from "@/lib/leaderboard-preview"
import { OG_SIZE } from "@/lib/og"
import { SITE } from "@/lib/site"
import { LeaderboardClient } from "./leaderboard-client"

type Props = PageProps<"/leaderboard/[guildId]">

const first = (value: string | string[] | undefined) => (Array.isArray(value) ? value[0] : value)

/**
 * Link previews for shared leaderboard links. Public boards show the server,
 * the tracker and period from the link, and the top 3. Members-only boards
 * show the server's name with the usual Otto image. Managers-only boards look
 * like any other Otto link.
 */
export async function generateMetadata({ params, searchParams }: Props): Promise<Metadata> {
  const { guildId } = await params
  const query = await searchParams
  const tracker = first(query.tracker)
  const period = first(query.period)
  const preview = await getLeaderboardPreview(guildId, tracker, period)
  if (!preview || preview.visibility === "managers") return {}

  const shared = { type: "website" as const, siteName: SITE.name }
  const title = `${preview.name} leaderboards`

  if (preview.visibility === "members") {
    const description = "For members of this server. Sign in with Discord to see who's on top."
    // Setting openGraph here replaces the inherited one, image included, so name Otto's own image (app/opengraph-image.tsx).
    const image = { url: "/opengraph-image", ...OG_SIZE, alt: "Otto" }
    return {
      openGraph: { ...shared, title, description, images: [image] },
      twitter: { card: "summary_large_image", title, description, images: [image] },
    }
  }

  const description = preview.board
    ? previewDescription(preview.board)
    : "No leaderboards yet. Add a tracker to get started."
  // A new image URL every few minutes, so apps that cache previews by URL pick up new standings.
  const version = Math.floor(Date.now() / (PREVIEW_REFRESH_SECONDS * 1000))
  const imageQuery = new URLSearchParams({ v: String(version) })
  if (preview.board) {
    imageQuery.set("tracker", preview.board.tracker.key)
    imageQuery.set("period", preview.board.period)
  }
  const image = {
    url: `/leaderboard/${guildId}/og?${imageQuery}`,
    ...OG_SIZE,
    alt: preview.board
      ? `${preview.name}: ${trackerText(preview.board.tracker)} leaderboard, ${preview.board.label}`
      : `${preview.name} on Otto`,
  }
  return {
    openGraph: { ...shared, title, description, images: [image] },
    twitter: { card: "summary_large_image", title, description, images: [image] },
  }
}

export default function LeaderboardPage() {
  return <LeaderboardClient />
}
