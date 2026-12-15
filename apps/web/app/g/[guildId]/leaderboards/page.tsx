"use client"

import { useQuery } from "convex/react"
import { api } from "@repo/backend/convex/_generated/api"

import { useGuild } from "@/components/app/guild-context"
import { LeaderboardView } from "@/components/app/leaderboard-view"
import { Skeleton } from "@/components/ui/skeleton"

export default function LeaderboardsPage() {
  const { guildId } = useGuild()
  const trackers = useQuery(api.trackers.list, { guildId })
  if (!trackers) return <Skeleton className="h-96 max-w-3xl" />
  return (
    <div className="max-w-3xl">
      <LeaderboardView guildId={guildId} trackers={trackers.filter((t) => t.enabled)} />
    </div>
  )
}
