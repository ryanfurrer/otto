"use client"

import * as React from "react"
import Link from "next/link"
import { useAction, useQuery } from "convex/react"
import { api } from "@repo/backend/convex/_generated/api"
import type { FunctionReturnType } from "convex/server"
import { Icon } from "@/components/ui/icon"
import { ArrowRight01Icon, LockIcon, ServerStack01Icon, ViewOffSlashIcon } from "@hugeicons/core-free-icons"

import { EmojiGlyph } from "@/components/app/emoji"
import { GuildAvatar } from "@/components/app/guild-avatar"
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Card, CardAction, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card"
import {
  Empty,
  EmptyContent,
  EmptyDescription,
  EmptyHeader,
  EmptyMedia,
  EmptyTitle,
} from "@/components/ui/empty"
import { Skeleton } from "@/components/ui/skeleton"
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group"
import type { Period } from "@/lib/periods"

/** Short labels, so all five fit on a phone. */
const PERIODS: { value: Period; label: string }[] = [
  { value: "day", label: "Day" },
  { value: "week", label: "Week" },
  { value: "month", label: "Month" },
  { value: "year", label: "Year" },
  { value: "all", label: "All time" },
]
type Server = NonNullable<FunctionReturnType<typeof api.member.home>>["servers"][number]

/** The member home: your servers, and your rank on every leaderboard in one place. */
export default function MemberHome() {
  const [period, setPeriod] = React.useState<Period>("week")
  const home = useQuery(api.member.home, { period })

  // Ask Discord which servers you're in now, once; the list above updates when it lands.
  const refresh = useAction(api.access.myGuilds)
  const [refreshing, setRefreshing] = React.useState(true)
  React.useEffect(() => {
    refresh({})
      .catch(() => {})
      .finally(() => setRefreshing(false))
  }, [refresh])

  return (
    <>
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div className="flex flex-col gap-1">
          <h2 className="text-xl font-medium">Your servers</h2>
          <p className="text-sm text-muted-foreground">Where you rank on each server&apos;s leaderboards.</p>
        </div>
        <ToggleGroup
          variant="outline"
          size="sm"
          value={[period]}
          onValueChange={(value) => {
            const next = value[0] as Period | undefined
            if (next) setPeriod(next)
          }}
        >
          {PERIODS.map((p) => (
            <ToggleGroupItem key={p.value} value={p.value}>
              {p.label}
            </ToggleGroupItem>
          ))}
        </ToggleGroup>
      </div>

      {home?.hidden && (
        <Alert>
          <Icon icon={ViewOffSlashIcon} />
          <AlertTitle>You&apos;re hidden from leaderboards</AlertTitle>
          <AlertDescription>
            Only you see these ranks. Change it in{" "}
            <Link href="/me/settings" className="underline underline-offset-4">
              Settings
            </Link>
            .
          </AlertDescription>
        </Alert>
      )}

      {home === undefined || (refreshing && home?.servers.length === 0) ? (
        <div className="flex flex-col gap-4">
          <Skeleton className="h-40" />
          <Skeleton className="h-40" />
        </div>
      ) : !home || home.servers.length === 0 ? (
        <Empty className="border">
          <EmptyHeader>
            <EmptyMedia variant="icon">
              <Icon icon={ServerStack01Icon} />
            </EmptyMedia>
            <EmptyTitle>No servers with Otto yet</EmptyTitle>
            <EmptyDescription>
              Otto isn&apos;t in any of your servers. Add it to a server you manage, or ask a
              server&apos;s admins to add it.
            </EmptyDescription>
          </EmptyHeader>
          <EmptyContent>
            <Button variant="outline" render={<Link href="/servers#add-otto" />}>
              Add Otto to a server
            </Button>
          </EmptyContent>
        </Empty>
      ) : (
        home.servers.map((server) => <ServerCard key={server.guildId} server={server} />)
      )}
    </>
  )
}

function ServerCard({ server }: { server: Server }) {
  const ranked = server.boards.filter((b) => b.rank !== null)
  return (
    <Card>
      <CardHeader>
        <CardTitle className="flex min-w-0 items-center gap-2">
          <GuildAvatar name={server.name} iconUrl={server.iconUrl} className="size-6" />
          <span className="truncate">{server.name}</span>
          {server.canManage && <Badge variant="secondary">Manager</Badge>}
        </CardTitle>
        <CardDescription>
          {!server.hubOpen
            ? "Only bot managers can see this server's leaderboards."
            : server.boards.length === 0
              ? "No leaderboards yet."
              : `${server.label}: on ${ranked.length} of ${server.boards.length} ${server.boards.length === 1 ? "leaderboard" : "leaderboards"}`}
        </CardDescription>
        {server.hubOpen && (
          <CardAction>
            <Button variant="outline" size="sm" render={<Link href={`/hub/${server.guildId}`} />}>
              Server Hub
              <Icon icon={ArrowRight01Icon} data-icon="inline-end" />
            </Button>
          </CardAction>
        )}
      </CardHeader>
      {server.hubOpen ? (
        server.boards.length > 0 && (
          <CardContent>
            <ul className="flex flex-col divide-y">
              {server.boards.map((board) => (
                <li key={board.tracker.key} className="flex items-center gap-3 py-2 text-sm first:pt-0 last:pb-0">
                  <EmojiGlyph
                    display={board.tracker.emojiDisplay}
                    imageUrl={board.tracker.emojiImageUrl}
                    className="size-5 text-lg"
                  />
                  <span className="min-w-0 flex-1 truncate">{board.tracker.name}</span>
                  <span className="text-muted-foreground tabular-nums">{board.count.toLocaleString()}</span>
                  <span className="w-14 text-end font-medium tabular-nums">
                    {board.rank === null ? <span className="font-normal text-muted-foreground">None</span> : `#${board.rank}`}
                  </span>
                </li>
              ))}
            </ul>
          </CardContent>
        )
      ) : (
        <CardContent className="flex items-center gap-2 text-sm text-muted-foreground">
          <Icon icon={LockIcon} className="size-4" />
          Private leaderboards
        </CardContent>
      )}
    </Card>
  )
}
