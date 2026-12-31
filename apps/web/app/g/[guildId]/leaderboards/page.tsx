"use client"

import Link from "next/link"
import { useQuery } from "convex/react"
import { api } from "@repo/backend/convex/_generated/api"
import { Icon } from "@/components/ui/icon"
import { TallyFiveIcon } from "@hugeicons/core-free-icons"

import { CopyLeaderboardLink } from "@/components/app/copy-leaderboard-link"
import { useGuild } from "@/components/app/guild-context"
import { LeaderboardView } from "@/components/app/leaderboard-view"
import { Button } from "@/components/ui/button"
import { Skeleton } from "@/components/ui/skeleton"
import { useMatchups } from "@/lib/use-matchups"

export default function LeaderboardsPage() {
  const { guildId } = useGuild()
  const trackers = useQuery(api.trackers.list, { guildId })
  const matchups = useMatchups(guildId)
  const settings = useQuery(api.guilds.getSettings, { guildId })
  if (!trackers || !matchups || !settings) return <Skeleton className="h-96 max-w-3xl" />
  return (
    <div className="flex max-w-3xl flex-col gap-6">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <p className="max-w-prose text-sm text-muted-foreground">
          Who&apos;s winning on each tracker that&apos;s on. Members see the same in Discord with commands like{" "}
          <code className="text-foreground">/{trackers.find((t) => t.enabled)?.key ?? "kudos"}</code>.
        </p>
        <div className="flex flex-wrap gap-2">
          <CopyLeaderboardLink
            guildId={guildId}
            guildName={settings.name}
            visibility={settings.leaderboardVisibility}
            canManage
            label="Copy link"
          />
          <Button variant="outline" render={<Link href={`/g/${guildId}/trackers`} />}>
            <Icon icon={TallyFiveIcon} data-icon="inline-start" />
            Manage trackers
          </Button>
        </div>
      </div>
      <LeaderboardView
        guildId={guildId}
        trackers={trackers.filter((t) => t.enabled)}
        matchups={matchups.filter((m) => m.enabled && m.waitingFor.length === 0)}
        settingsHref={(key) => `/g/${guildId}/trackers/${encodeURIComponent(key)}#top-reactors`}
      />
    </div>
  )
}
