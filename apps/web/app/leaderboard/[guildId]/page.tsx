"use client"

import Link from "next/link"
import { useParams } from "next/navigation"
import { useQuery } from "convex/react"
import { api } from "@repo/backend/convex/_generated/api"

import { GuildAvatar } from "@/components/app/guild-avatar"
import { LeaderboardView } from "@/components/app/leaderboard-view"
import {
  Empty,
  EmptyDescription,
  EmptyHeader,
  EmptyTitle,
} from "@/components/ui/empty"
import { Skeleton } from "@/components/ui/skeleton"
import { SITE } from "@/lib/site"

/** Read-only, no sign-in needed. Only works when the server's leaderboard is public. */
export default function PublicLeaderboardPage() {
  const { guildId } = useParams<{ guildId: string }>()
  const guild = useQuery(api.leaderboards.publicGuild, { guildId })

  return (
    <div className="flex min-h-svh flex-col">
      <title>
        {guild === undefined
          ? "Leaderboards"
          : guild === null
            ? "Leaderboard not available"
            : `${guild.name} leaderboards`}
      </title>
      <header className="flex h-14 items-center border-b px-4">
        <Link href="/" className="font-medium">
          {SITE.name}
        </Link>
      </header>
      <main className="mx-auto flex w-full max-w-3xl flex-col gap-6 px-4 py-8">
        {guild === undefined ? (
          <>
            <Skeleton className="h-12 w-64" />
            <Skeleton className="h-96" />
          </>
        ) : guild === null ? (
          <Empty className="border">
            <EmptyHeader>
              <EmptyTitle>Leaderboard not available</EmptyTitle>
              <EmptyDescription>
                This server doesn&apos;t exist or hasn&apos;t made its leaderboard public.
              </EmptyDescription>
            </EmptyHeader>
          </Empty>
        ) : (
          <>
            <div className="flex items-center gap-3">
              <GuildAvatar name={guild.name} iconUrl={guild.iconUrl} className="size-12" />
              <div className="flex flex-col">
                <h1 className="text-xl font-medium">{guild.name}</h1>
                <p className="text-sm text-muted-foreground">Days and weeks follow {guild.timezone} time</p>
              </div>
            </div>
            <LeaderboardView guildId={guildId} trackers={guild.trackers} />
          </>
        )}
      </main>
    </div>
  )
}
