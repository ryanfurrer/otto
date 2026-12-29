"use client"

import * as React from "react"
import { usePaginatedQuery } from "convex/react"
import { api } from "@repo/backend/convex/_generated/api"
import { Icon } from "@/components/ui/icon"
import { ArrowLeft01Icon, ArrowRight01Icon, Clock01Icon } from "@hugeicons/core-free-icons"

import { UserAvatar } from "@/components/app/guild-avatar"
import { Button } from "@/components/ui/button"
import { Card, CardContent, CardFooter } from "@/components/ui/card"
import { Empty, EmptyDescription, EmptyHeader, EmptyMedia, EmptyTitle } from "@/components/ui/empty"
import { Skeleton } from "@/components/ui/skeleton"
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table"
import { fullTime, shortTime } from "@/lib/time"

const PAGE_SIZE = 25

const ACTIONS: Record<string, string> = {
  "limit.update": "Changed a limit",
  "staff.add": "Added staff",
  "staff.remove": "Removed staff",
  "staff.code": "Made a new setup code",
  "staff.setup": "Set up sign-in",
  "staff.role": "Changed a role",
  "ai.model": "Changed an AI model",
  "ai.budget": "Changed the AI budget",
  "linear.create": "Filed a Linear issue",
  "answer.review": "Reviewed a Not useful answer",
}

const REVIEW_OUTCOMES: Record<string, string> = {
  fixPrompt: "Needs a prompt fix",
  savedReply: "Needs a saved reply",
  ignore: "Ignored",
}

function detailsOf(action: string, details: string) {
  return action === "answer.review" ? (REVIEW_OUTCOMES[details] ?? details) : details
}

/** Everything changed in the staff area, newest first, 25 to a page. Same shape as a server's audit log. */
export default function StaffAuditPage() {
  const { results, status, loadMore } = usePaginatedQuery(api.staff.auditLog, {}, { initialNumItems: PAGE_SIZE })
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
          <EmptyDescription>Changes made in the staff area show up here: limits, AI settings, staff, reviewed answers and issues filed.</EmptyDescription>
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
            {/* Phones fold Who under What, and move a short When to the end. */}
            <TableRow>
              <TableHead className="hidden sm:table-cell">When</TableHead>
              <TableHead className="hidden sm:table-cell">Who</TableHead>
              <TableHead>What</TableHead>
              <TableHead className="text-end sm:hidden">When</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {rows.map((row) => {
              const actor = (
                <>
                  <UserAvatar name={row.actor.name} avatarUrl={row.actor.avatarUrl} className="size-6" />
                  <span className="truncate">{row.actor.name}</span>
                </>
              )
              return (
                <TableRow key={row.id}>
                  <TableCell className="hidden whitespace-nowrap text-muted-foreground sm:table-cell">
                    {fullTime.format(row.at)}
                  </TableCell>
                  <TableCell className="hidden sm:table-cell">
                    <div className="flex items-center gap-2">{actor}</div>
                  </TableCell>
                  <TableCell className="w-full whitespace-normal max-sm:align-top sm:min-w-64">
                    <div className="flex flex-col">
                      <span>{ACTIONS[row.action] ?? row.action}</span>
                      {row.details && <span className="text-muted-foreground">{detailsOf(row.action, row.details)}</span>}
                      <div className="mt-1.5 flex min-w-0 items-center gap-2 sm:hidden">{actor}</div>
                    </div>
                  </TableCell>
                  <TableCell className="text-end whitespace-nowrap text-muted-foreground max-sm:align-top sm:hidden">
                    <time dateTime={new Date(row.at).toISOString()} title={fullTime.format(row.at)}>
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
