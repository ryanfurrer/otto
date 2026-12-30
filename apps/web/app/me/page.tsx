"use client"

import * as React from "react"
import Link from "next/link"
import { useAction, useQuery } from "convex/react"
import { api } from "@repo/backend/convex/_generated/api"
import type { FunctionReturnType } from "convex/server"
import { Icon } from "@/components/ui/icon"
import { UPDATING_TEXT, UpdatingSpinner } from "@/components/app/updating"
import { TEXT_LINK } from "@/components/app/links"
import { ArrowRight01Icon, ServerStack01Icon, ViewOffSlashIcon } from "@hugeicons/core-free-icons"

import { EmojiGlyph } from "@/components/app/emoji"
import { FavoriteButton } from "@/components/app/favorite"
import { CARD_ACTION_BELOW_ON_PHONES } from "@/components/app/row-actions"
import { GuildAvatar } from "@/components/app/guild-avatar"
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Card, CardAction, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card"
import { Empty, EmptyContent, EmptyDescription, EmptyHeader, EmptyMedia, EmptyTitle } from "@/components/ui/empty"
import { Skeleton } from "@/components/ui/skeleton"
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs"
import { errorMessage } from "@/lib/errors"
import type { Period } from "@/lib/periods"
import { useKeepWhileLoading } from "@/lib/use-keep-while-loading"
import { cn } from "@/lib/utils"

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
  const { data: home, updating } = useKeepWhileLoading(useQuery(api.member.home, { period }), period)

  // Ask Discord which servers you're in now, once; the list above updates when it lands.
  const refresh = useAction(api.access.myGuilds)
  const [refreshing, setRefreshing] = React.useState(true)
  const [refreshError, setRefreshError] = React.useState<string | null>(null)
  React.useEffect(() => {
    refresh({})
      .catch((e) => setRefreshError(errorMessage(e)))
      .finally(() => setRefreshing(false))
  }, [refresh])

  return (
    <>
      <div className="flex flex-wrap items-end justify-between gap-4">
        <p className="max-w-prose text-sm text-muted-foreground">Where you rank on each server&apos;s leaderboards.</p>
        <div className="flex flex-row-reverse items-center gap-2 sm:flex-row">
          <UpdatingSpinner updating={updating} />
          <Tabs value={period} onValueChange={(value) => setPeriod(value as Period)}>
            <TabsList aria-label="Period">
              {PERIODS.map((p) => (
                <TabsTrigger key={p.value} value={p.value}>
                  {p.label}
                </TabsTrigger>
              ))}
            </TabsList>
          </Tabs>
        </div>
      </div>

      {home?.hidden && (
        <Alert>
          <Icon icon={ViewOffSlashIcon} />
          <AlertTitle>You&apos;re hidden from leaderboards</AlertTitle>
          <AlertDescription>
            Only you see these ranks. Change it in{" "}
            <Link href="/account#leaderboards" className={TEXT_LINK}>
              Account settings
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
        refreshError ? (
          <Alert variant="destructive">
            <AlertTitle>Couldn&apos;t check your servers</AlertTitle>
            <AlertDescription>{refreshError}</AlertDescription>
          </Alert>
        ) : (
          <Empty className="border">
            <EmptyHeader>
              <EmptyMedia variant="icon">
                <Icon icon={ServerStack01Icon} />
              </EmptyMedia>
              <EmptyTitle>No servers with Otto yet</EmptyTitle>
              <EmptyDescription>
                Add Otto to a server you manage, or ask a server&apos;s admins to add it.
              </EmptyDescription>
            </EmptyHeader>
            <EmptyContent>
              <Button variant="outline" render={<Link href="/servers#add-otto" />}>
                Add Otto to a server
              </Button>
            </EmptyContent>
          </Empty>
        )
      ) : (
        home.servers.map((server) => <ServerCard key={server.guildId} server={server} updating={updating} />)
      )}
    </>
  )
}

function ServerCard({ server, updating }: { server: Server; updating: boolean }) {
  const ranked = server.boards.filter((b) => b.rank !== null)
  return (
    <Card aria-busy={updating}>
      <CardHeader className={CARD_ACTION_BELOW_ON_PHONES.header}>
        <CardTitle className="flex min-w-0 items-center gap-2">
          <GuildAvatar name={server.name} iconUrl={server.iconUrl} className="size-7" />
          <span className="truncate">{server.name}</span>
          <FavoriteButton guildId={server.guildId} name={server.name} favorite={server.favorite} />
          {server.canManage && <Badge variant="secondary">Manager</Badge>}
        </CardTitle>
        <CardDescription>
          {!server.hubOpen ? (
            "Only server admins can see this server's leaderboards."
          ) : server.boards.length === 0 ? (
            "No leaderboards yet."
          ) : (
            <>
              {server.label}: <br className="sm:hidden" />
              ranked on {ranked.length} of {server.boards.length}{" "}
              {server.boards.length === 1 ? "leaderboard" : "leaderboards"}
            </>
          )}
        </CardDescription>
        <CardAction className={cn("flex items-center gap-1", CARD_ACTION_BELOW_ON_PHONES.action)}>
          {server.hubOpen && (
            <Button variant="outline" size="sm" render={<Link href={`/hub/${server.guildId}`} />}>
              Server Hub
              <Icon icon={ArrowRight01Icon} data-icon="inline-end" />
            </Button>
          )}
        </CardAction>
      </CardHeader>
      {server.hubOpen ? (
        server.boards.length > 0 && (
          <CardContent data-updating={updating || undefined} className={UPDATING_TEXT}>
            <ul className="flex flex-col divide-y">
              {server.boards.map((board) => (
                <li key={board.tracker.key} className="flex items-center gap-3 py-2 text-sm first:pt-0 last:pb-0">
                  <EmojiGlyph
                    display={board.tracker.emojiDisplay}
                    imageUrl={board.tracker.emojiImageUrl}
                    className="size-5"
                  />
                  <span className="min-w-0 flex-1 truncate">{board.tracker.name}</span>
                  <span className="text-muted-foreground tabular-nums">{board.count.toLocaleString()}</span>
                  <span className="w-20 text-end font-medium tabular-nums">
                    {board.rank === null ? (
                      <span className="font-normal text-muted-foreground">Not ranked</span>
                    ) : (
                      `#${board.rank}`
                    )}
                  </span>
                </li>
              ))}
            </ul>
          </CardContent>
        )
      ) : null}
    </Card>
  )
}
