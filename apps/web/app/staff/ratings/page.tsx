"use client"

import * as React from "react"
import { useQuery } from "convex/react"
import type { FunctionReturnType } from "convex/server"
import { api } from "@repo/backend/convex/_generated/api"
import { FEATURE_AREAS, RATING_AREAS } from "@repo/backend/convex/lib/ratings"
import { Icon } from "@/components/ui/icon"
import { LinkSquare02Icon, ThumbsDownIcon, ThumbsUpIcon } from "@hugeicons/core-free-icons"

import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card"
import { Empty, EmptyDescription, EmptyHeader, EmptyMedia, EmptyTitle } from "@/components/ui/empty"
import { Skeleton } from "@/components/ui/skeleton"
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table"
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip"
import { featureLabel } from "@/lib/feature-labels"
import { fullTime, shortTime } from "@/lib/time"

import { RatingsTrend } from "./ratings-trend"

type Ratings = FunctionReturnType<typeof api.staff.ratings>
type Group = Ratings["groups"][number]
type Tally = Group["month"]

const number = new Intl.NumberFormat()

/** Each area gets its own table, so summaries and AI answers are read apart. Same areas as the trend chart. */
const AREAS: { title: string; features: string[] }[] = RATING_AREAS.map((area) => ({
  title: area.label,
  features: Object.entries(FEATURE_AREAS)
    .filter(([, key]) => key === area.key)
    .map(([feature]) => feature),
}))

function areaGroups(groups: Group[]) {
  const known = new Set(AREAS.flatMap((a) => a.features))
  const areas = AREAS.map((area) => ({
    title: area.title,
    groups: groups.filter((g) => area.features.includes(g.feature)),
  }))
  const other = groups.filter((g) => !known.has(g.feature))
  if (other.length > 0) areas.push({ title: "Other", groups: other })
  return areas.filter((area) => area.groups.length > 0)
}

/** Share of votes that said useful, 0 to 100, or null with no votes. */
function usefulShare(tally: Tally) {
  const votes = tally.up + tally.down
  return votes === 0 ? null : Math.round((tally.up / votes) * 100)
}

/**
 * How people rate Otto's AI replies with its 👍 and 👎 buttons, per feature and prompt
 * version, so a worse prompt shows up next to the one it replaced.
 */
export default function RatingsPage() {
  const ratings = useQuery(api.staff.ratings)

  if (!ratings) {
    return (
      <div className="flex flex-col gap-6">
        <Skeleton className="h-24" />
        <Skeleton className="h-64" />
      </div>
    )
  }

  if (ratings.groups.length === 0 && ratings.notUseful.length === 0) {
    return (
      <Empty className="border">
        <EmptyHeader>
          <EmptyMedia variant="icon">
            <Icon icon={ThumbsUpIcon} />
          </EmptyMedia>
          <EmptyTitle>No ratings yet</EmptyTitle>
          <EmptyDescription>
            Otto adds 👍 Useful and 👎 Not useful buttons to the summaries and AI answers it posts. Votes show up here,
            by UTC day.
          </EmptyDescription>
        </EmptyHeader>
      </Empty>
    )
  }

  const total = ratings.groups.reduce(
    (sum, g) => ({
      replies: sum.replies + g.month.replies,
      up: sum.up + g.month.up,
      down: sum.down + g.month.down,
    }),
    { replies: 0, up: 0, down: 0 }
  )
  const share = usefulShare(total)

  return (
    <>
      <p className="text-sm text-muted-foreground">
        Votes on Otto&apos;s AI replies across every server, by UTC day. Who voted isn&apos;t shown.
      </p>
      <div className="grid grid-cols-3 gap-3">
        <Stat label="Replies, 30 days" value={number.format(total.replies)} />
        <Stat label="Votes, 30 days" value={number.format(total.up + total.down)} />
        <Stat label="Useful, 30 days" value={share === null ? "None yet" : `${share}%`} />
      </div>
      <RatingsTrend />
      {areaGroups(ratings.groups).map((area) => (
        <Card key={area.title}>
          <CardHeader>
            <CardTitle>{area.title}</CardTitle>
            <CardDescription>
              By prompt. The prompt&apos;s code changes whenever its text does, so a new prompt or model gets its own
              row next to the last one.
            </CardDescription>
          </CardHeader>
          <CardContent>
            <PromptTable groups={area.groups} />
          </CardContent>
        </Card>
      ))}
      <Card>
        <CardHeader>
          <CardTitle>Recently not useful</CardTitle>
          <CardDescription>The latest replies someone voted 👎. Open one to see what went wrong.</CardDescription>
        </CardHeader>
        <CardContent>
          {ratings.notUseful.length === 0 ? (
            <p className="text-sm text-muted-foreground">Nobody has voted 👎 yet.</p>
          ) : (
            <NotUsefulTable replies={ratings.notUseful} />
          )}
        </CardContent>
      </Card>
    </>
  )
}

function Stat({ label, value }: { label: string; value: string }) {
  return (
    <Card size="sm">
      <CardContent className="flex flex-col gap-1">
        <span className="text-xs text-muted-foreground">{label}</span>
        <span className="text-2xl font-semibold tabular-nums">{value}</span>
      </CardContent>
    </Card>
  )
}

function PromptTable({ groups }: { groups: Group[] }) {
  return (
    <Table>
      <TableHeader>
        <TableRow>
          <TableHead>Prompt</TableHead>
          <TableHead className="hidden w-16 text-end sm:table-cell">Replies</TableHead>
          <TableHead className="hidden w-28 sm:table-cell">30 days</TableHead>
          <TableHead className="w-28 text-end">This week</TableHead>
        </TableRow>
      </TableHeader>
      <TableBody>
        {groups.map((g) => (
          <TableRow key={`${g.feature}/${g.prompt}/${g.model}`}>
            <TableCell className="whitespace-normal">
              <div className="flex flex-col gap-0.5">
                <span className="font-medium">{featureLabel(g.feature)}</span>
                <span className="font-mono text-xs text-muted-foreground">
                  {g.prompt} <span className="whitespace-nowrap">({g.model})</span>
                </span>
              </div>
            </TableCell>
            <TableCell className="hidden text-end tabular-nums sm:table-cell">
              {number.format(g.month.replies)}
            </TableCell>
            <TableCell className="hidden sm:table-cell">
              <UsefulBar tally={g.month} />
            </TableCell>
            <TableCell className="text-end">
              <WeekChange week={g.week} lastWeek={g.lastWeek} />
            </TableCell>
          </TableRow>
        ))}
      </TableBody>
    </Table>
  )
}

/** Useful against not useful as one thin split bar, with the share above it. */
function UsefulBar({ tally }: { tally: Tally }) {
  const share = usefulShare(tally)
  const votes = tally.up + tally.down
  if (share === null) return <span className="text-muted-foreground">No votes</span>
  return (
    <Tooltip>
      <TooltipTrigger
        render={<div className="flex flex-col gap-1.5" />}
        aria-label={`${share}% useful: ${tally.up} useful, ${tally.down} not useful`}
      >
        <span className="text-xs tabular-nums">
          {share}% <span className="text-muted-foreground">of {number.format(votes)}</span>
        </span>
        <div className="flex h-1.5 gap-0.5 overflow-hidden">
          {tally.up > 0 && <div className="rounded-full bg-success" style={{ flexGrow: tally.up }} />}
          {tally.down > 0 && <div className="rounded-full bg-destructive" style={{ flexGrow: tally.down }} />}
        </div>
      </TooltipTrigger>
      <TooltipContent>
        {number.format(tally.up)} useful, {number.format(tally.down)} not useful
      </TooltipContent>
    </Tooltip>
  )
}

/** This week's useful share, and how many points it moved from the week before. */
function WeekChange({ week, lastWeek }: { week: Tally; lastWeek: Tally }) {
  const now = usefulShare(week)
  const before = usefulShare(lastWeek)
  if (now === null) return <span className="text-muted-foreground">No votes</span>
  const change = before === null ? null : now - before
  return (
    <div className="flex flex-col items-end gap-1">
      <span className="tabular-nums">{now}%</span>
      {change === null ? (
        <span className="text-xs text-muted-foreground">New this week</span>
      ) : (
        <Badge
          variant={change > 0 ? "success" : change < 0 ? "destructive" : "secondary"}
          className="tabular-nums"
          title={`Last week: ${before}%`}
        >
          {change > 0 ? "+" : change < 0 ? "−" : ""}
          {Math.abs(change)} pts
        </Badge>
      )}
    </div>
  )
}

function NotUsefulTable({ replies }: { replies: Ratings["notUseful"] }) {
  return (
    <Table>
      <TableHeader>
        <TableRow>
          <TableHead>Reply</TableHead>
          <TableHead className="hidden w-28 sm:table-cell">Votes</TableHead>
          <TableHead className="w-20 text-end">Voted</TableHead>
          <TableHead className="w-10">
            <span className="sr-only">Open</span>
          </TableHead>
        </TableRow>
      </TableHeader>
      <TableBody>
        {replies.map((reply) => {
          const votes = <Votes up={reply.up} down={reply.down} />
          return (
            <TableRow key={reply.id}>
              <TableCell className="whitespace-normal">
                <div className="flex flex-col gap-0.5">
                  <span className="font-medium">{featureLabel(reply.feature)}</span>
                  <span className="text-muted-foreground">{reply.guildName}</span>
                  <div className="mt-1 sm:hidden">{votes}</div>
                </div>
              </TableCell>
              <TableCell className="hidden sm:table-cell">{votes}</TableCell>
              <TableCell className="text-end whitespace-nowrap text-muted-foreground max-sm:align-top">
                <time dateTime={new Date(reply.lastDownAt).toISOString()} title={fullTime.format(reply.lastDownAt)}>
                  {shortTime(reply.lastDownAt)}
                </time>
              </TableCell>
              <TableCell className="max-sm:align-top">
                <Tooltip>
                  <TooltipTrigger
                    render={
                      <Button
                        variant="ghost"
                        size="icon-sm"
                        aria-label="Open in Discord"
                        render={<a href={reply.url} target="_blank" rel="noreferrer" />}
                      />
                    }
                  >
                    <Icon icon={LinkSquare02Icon} />
                  </TooltipTrigger>
                  <TooltipContent>Open in Discord</TooltipContent>
                </Tooltip>
              </TableCell>
            </TableRow>
          )
        })}
      </TableBody>
    </Table>
  )
}

function Votes({ up, down }: { up: number; down: number }) {
  return (
    <div className="flex items-center gap-3 text-muted-foreground tabular-nums">
      <span className="flex items-center gap-1" aria-label={`${up} useful`}>
        <Icon icon={ThumbsUpIcon} className="size-3.5" />
        {number.format(up)}
      </span>
      <span className="flex items-center gap-1" aria-label={`${down} not useful`}>
        <Icon icon={ThumbsDownIcon} className="size-3.5" />
        {number.format(down)}
      </span>
    </div>
  )
}
