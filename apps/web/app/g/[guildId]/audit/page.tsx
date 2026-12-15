"use client"

import * as React from "react"
import { usePaginatedQuery } from "convex/react"
import { api } from "@repo/backend/convex/_generated/api"
import { Icon } from "@/components/ui/icon"
import { ArrowLeft01Icon, ArrowRight01Icon, Clock01Icon } from "@hugeicons/core-free-icons"

import { UserAvatar } from "@/components/app/guild-avatar"
import { useGuild } from "@/components/app/guild-context"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Card, CardContent, CardFooter } from "@/components/ui/card"
import {
  Empty,
  EmptyDescription,
  EmptyHeader,
  EmptyMedia,
  EmptyTitle,
} from "@/components/ui/empty"
import { Skeleton } from "@/components/ui/skeleton"
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table"
import { actionLabel, auditDetails } from "@/lib/audit"

const formatter = new Intl.DateTimeFormat(undefined, { dateStyle: "medium", timeStyle: "short" })
const PAGE_SIZE = 25
const timeOnly = new Intl.DateTimeFormat(undefined, { timeStyle: "short" })
const dayOnly = new Intl.DateTimeFormat(undefined, { month: "short", day: "numeric" })
const dayAndYear = new Intl.DateTimeFormat(undefined, { dateStyle: "medium" })

/** "4:24 PM" today, "Dec 14" this year, "Dec 14, 2025" before that. */
function shortTime(at: number) {
  const date = new Date(at)
  const now = new Date()
  if (date.toDateString() === now.toDateString()) return timeOnly.format(date)
  return date.getFullYear() === now.getFullYear() ? dayOnly.format(date) : dayAndYear.format(date)
}

export default function AuditPage() {
  const { guildId, channelName, roleName } = useGuild()
  const { results, status, loadMore } = usePaginatedQuery(
    api.guilds.auditLog,
    { guildId },
    { initialNumItems: PAGE_SIZE },
  )
  const [page, setPage] = React.useState(0)

  if (status === "LoadingFirstPage") return <Skeleton className="h-64" />
  if (results.length === 0) {
    return (
      <Empty className="border">
        <EmptyHeader>
          <EmptyMedia variant="icon">
            <Icon icon={Clock01Icon} />
          </EmptyMedia>
          <EmptyTitle>Nothing yet</EmptyTitle>
          <EmptyDescription>Changes made from Discord or this dashboard show up here.</EmptyDescription>
        </EmptyHeader>
      </Empty>
    )
  }

  const rows = results.slice(page * PAGE_SIZE, (page + 1) * PAGE_SIZE)
  const loadedNext = results.length > (page + 1) * PAGE_SIZE
  const hasNext = loadedNext || status === "CanLoadMore"
  const next = () => {
    if (!loadedNext) loadMore(PAGE_SIZE)
    setPage(page + 1)
  }
  const first = page * PAGE_SIZE + 1

  return (
    <Card>
      <CardContent>
        <Table>
          <TableHeader>
            {/* Phones fold Who and From under What, and move a short When to the end. */}
            <TableRow>
              <TableHead className="hidden sm:table-cell">When</TableHead>
              <TableHead className="hidden sm:table-cell">Who</TableHead>
              <TableHead>What</TableHead>
              <TableHead className="hidden sm:table-cell">From</TableHead>
              <TableHead className="text-end sm:hidden">When</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {rows.map((row) => {
              const source = <Badge variant="outline">{row.source === "discord" ? "Discord" : "Dashboard"}</Badge>
              const actor = (
                <>
                  <UserAvatar name={row.actorName ?? "?"} avatarUrl={row.actorAvatarUrl} className="size-6" />
                  <span className="truncate">{row.actorName ?? row.actorId}</span>
                </>
              )
              return (
                <TableRow key={row._id}>
                  <TableCell className="hidden whitespace-nowrap text-muted-foreground sm:table-cell">
                    {formatter.format(row.at)}
                  </TableCell>
                  <TableCell className="hidden sm:table-cell">
                    <div className="flex items-center gap-2">{actor}</div>
                  </TableCell>
                  <TableCell className="w-full whitespace-normal max-sm:align-top sm:min-w-64">
                    <div className="flex flex-col">
                      <span>{actionLabel(row.action)}</span>
                      {row.details && (
                        <span className="text-muted-foreground">
                          {auditDetails(row.details, { channelName, roleName })}
                        </span>
                      )}
                      <div className="mt-1.5 flex min-w-0 items-center gap-2 sm:hidden">
                        {actor}
                        {source}
                      </div>
                    </div>
                  </TableCell>
                  <TableCell className="hidden sm:table-cell">{source}</TableCell>
                  <TableCell className="text-end whitespace-nowrap max-sm:align-top text-muted-foreground sm:hidden">
                    <time dateTime={new Date(row.at).toISOString()} title={formatter.format(row.at)}>
                      {shortTime(row.at)}
                    </time>
                  </TableCell>
                </TableRow>
              )
            })}
          </TableBody>
        </Table>
        {rows.length === 0 && <Skeleton className="h-48" />}
      </CardContent>
      {(page > 0 || hasNext) && (
        <CardFooter className="justify-between gap-2">
          <span className="text-sm text-muted-foreground">
            {rows.length > 0 ? `${first} to ${first + rows.length - 1}` : "Loading"}
          </span>
          <div className="flex gap-2">
            <Button variant="outline" disabled={page === 0} onClick={() => setPage(page - 1)}>
              <Icon icon={ArrowLeft01Icon} data-icon="inline-start" />
              Newer
            </Button>
            <Button variant="outline" disabled={!hasNext || status === "LoadingMore"} onClick={next}>
              Older
              <Icon icon={ArrowRight01Icon} data-icon="inline-end" />
            </Button>
          </div>
        </CardFooter>
      )}
    </Card>
  )
}
