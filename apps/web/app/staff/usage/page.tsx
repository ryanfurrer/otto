"use client"

import * as React from "react"
import Link from "next/link"
import { useQuery } from "convex/react"
import type { FunctionReturnType } from "convex/server"
import { api } from "@repo/backend/convex/_generated/api"

import { TEXT_LINK } from "@/components/app/links"
import { useStaffRole } from "@/components/app/staff-role"
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card"
import { Empty, EmptyDescription, EmptyHeader, EmptyMedia, EmptyTitle } from "@/components/ui/empty"
import { Icon } from "@/components/ui/icon"
import { Analytics01Icon } from "@hugeicons/core-free-icons"
import { Skeleton } from "@/components/ui/skeleton"
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table"
import { featureLabel } from "@/lib/feature-labels"

type Usage = FunctionReturnType<typeof api.staff.usage>
type AiSpend = FunctionReturnType<typeof api.staff.aiSpend>
type Feature = Usage["features"][number]

const KINDS = [
  {
    key: "feature",
    title: "Features",
    description: "Everything Otto did, whether someone asked or it ran on its own.",
  },
  { key: "command", title: "Slash commands", description: "Tracker commands are counted together." },
  { key: "app", title: "Apps menu", description: "Picked from a message's right-click menu in Discord." },
  { key: "mention", title: "@Otto", description: "Messages that mention Otto or reply to it." },
] as const

function kindOf(feature: string) {
  const prefix = feature.split(":")[0]
  return KINDS.some((k) => k.key === prefix) ? prefix : "feature"
}

function labelOf(feature: string) {
  const [prefix, ...rest] = feature.split(":")
  const name = rest.join(":")
  if (prefix === "command") return name === "tracker" ? "Tracker commands" : name
  if (prefix === "app") return name
  if (prefix === "mention") {
    if (name === "other") return "@Otto (anything else)"
    if (name === "reply") return "Replies to Otto (anything else)"
    return `@Otto ${name}`
  }
  return featureLabel(feature)
}

const number = new Intl.NumberFormat()
const dayName = new Intl.DateTimeFormat(undefined, {
  weekday: "short",
  month: "short",
  day: "numeric",
  timeZone: "UTC",
})

/** How much each command and feature is used, across every server. Counts only, never who. */
export default function UsagePage() {
  const usage = useQuery(api.staff.usage)
  const spend = useQuery(api.staff.aiSpend)

  if (!usage || !spend) {
    return (
      <div className="flex flex-col gap-6">
        <Skeleton className="h-24" />
        <Skeleton className="h-64" />
      </div>
    )
  }

  if (usage.features.length === 0) {
    return (
      <Empty className="border">
        <EmptyHeader>
          <EmptyMedia variant="icon">
            <Icon icon={Analytics01Icon} />
          </EmptyMedia>
          <EmptyTitle>No usage yet</EmptyTitle>
          <EmptyDescription>Counts show up here as people use Otto.</EmptyDescription>
        </EmptyHeader>
      </Empty>
    )
  }

  // Features are what Otto did; commands, apps and mentions are how people asked.
  const features = usage.features.filter((f) => kindOf(f.feature) === "feature")
  const sum = (pick: (f: Feature) => number) => features.reduce((a, f) => a + pick(f), 0)

  return (
    <>
      <p className="trim-y text-sm text-muted-foreground">
        Counts across every server, with days in UTC. They don&apos;t show who used what.
      </p>
      <div className="grid grid-cols-3 gap-3">
        <Stat label="Times used today" value={sum((f) => f.today)} />
        <Stat label="Times used, 7 days" value={sum((f) => f.week)} />
        <Stat label="Times used, 30 days" value={sum((f) => f.month)} />
      </div>
      <AiSpendCard spend={spend} />
      {KINDS.map((kind) => {
        const rows = usage.features.filter((f) => kindOf(f.feature) === kind.key)
        if (rows.length === 0) return null
        return (
          <Card key={kind.key}>
            <CardHeader>
              <CardTitle>{kind.title}</CardTitle>
              <CardDescription>{kind.description}</CardDescription>
            </CardHeader>
            <CardContent>
              <UsageTable rows={rows} days={usage.days} />
            </CardContent>
          </Card>
        )
      })}
    </>
  )
}

function Stat({ label, value }: { label: string; value: number }) {
  return (
    <Card size="sm">
      <CardContent className="flex flex-col gap-1">
        <span className="text-xs text-muted-foreground">{label}</span>
        <span className="text-2xl font-semibold tabular-nums">{number.format(value)}</span>
      </CardContent>
    </Card>
  )
}

function UsageTable({ rows, days }: { rows: Feature[]; days: string[] }) {
  return (
    <Table>
      <TableHeader>
        <TableRow>
          <TableHead>Name</TableHead>
          <TableHead className="w-14 text-end">Today</TableHead>
          <TableHead className="w-14 text-end">7 days</TableHead>
          <TableHead className="w-16 text-end">30 days</TableHead>
          <TableHead className="hidden w-40 sm:table-cell">Each day</TableHead>
        </TableRow>
      </TableHeader>
      <TableBody>
        {rows.map((row) => (
          <TableRow key={row.feature}>
            <TableCell className="font-medium break-words whitespace-normal">{labelOf(row.feature)}</TableCell>
            <TableCell className="text-end tabular-nums">{number.format(row.today)}</TableCell>
            <TableCell className="text-end tabular-nums">{number.format(row.week)}</TableCell>
            <TableCell className="text-end tabular-nums">{number.format(row.month)}</TableCell>
            <TableCell className="hidden sm:table-cell">
              <Daily daily={row.daily} days={days} name={labelOf(row.feature)} />
            </TableCell>
          </TableRow>
        ))}
      </TableBody>
    </Table>
  )
}

/** 30 thin bars, oldest first. Hover a day for its count. */
function Daily({ daily, days, name }: { daily: number[]; days: string[]; name: string }) {
  const max = Math.max(1, ...daily)
  return (
    <div className="flex h-6 items-end gap-px" role="img" aria-label={`${name}, each of the last 30 days`}>
      {daily.map((count, i) => (
        <div key={days[i]} title={`${dayName.format(new Date(days[i]))}: ${number.format(count)}`} className="flex h-full flex-1 items-end">
          <div
            className="w-full rounded-t-[2px] bg-primary/70 hover:bg-primary"
            style={{
              height: count === 0 ? 1 : `${Math.max(8, (count / max) * 100)}%`,
              opacity: count === 0 ? 0.25 : 1,
            }}
          />
        </div>
      ))}
    </div>
  )
}

const MODEL_LABELS: Record<string, string> = {
  "claude-haiku-5-5": "Haiku 5.5",
  "claude-sonnet-5-5": "Sonnet 5.5",
  "claude-opus-5-5": "Opus 5.5",
}

/** Dollars with cents, and more places for amounts under a dollar so small spend doesn't show as $0.00. */
function usd(value: number) {
  return new Intl.NumberFormat("en-US", {
    style: "currency",
    currency: "USD",
    minimumFractionDigits: 2,
    maximumFractionDigits: value > 0 && value < 1 ? 4 : 2,
  }).format(value)
}

function monthName(month: string) {
  const [year, m] = month.split("-").map(Number)
  return new Date(Date.UTC(year, m - 1, 15)).toLocaleDateString("en-US", { month: "long", year: "numeric", timeZone: "UTC" })
}

/** What Otto paid for AI this month, against the budget, by feature and model. */
function AiSpendCard({ spend }: { spend: AiSpend }) {
  const { role } = useStaffRole()
  const share = spend.budget ? spend.total / spend.budget : null
  return (
    <Card>
      <CardHeader>
        <CardTitle>AI spend in {monthName(spend.month)}</CardTitle>
        <CardDescription>
          Estimated from the tokens used. Last month was {usd(spend.lastMonthTotal)}. Months follow Chicago time.
        </CardDescription>
      </CardHeader>
      <CardContent className="flex flex-col gap-6">
        <div className="flex flex-col gap-3">
          <p className="trim-y text-sm text-muted-foreground">
            <span className="text-2xl font-semibold text-foreground tabular-nums">{usd(spend.total)}</span>
            {spend.budget !== null ? (
              <>
                {" "}
                of the {usd(spend.budget)} budget ({Math.round(share! * 100)}%)
              </>
            ) : (
              <>
                {" "}
                with no budget.
                {role === "owner" && (
                  <>
                    {" "}
                    <Link href="/staff/limits" className={TEXT_LINK}>
                      Set one
                    </Link>
                  </>
                )}
              </>
            )}
          </p>
          {share !== null && (
            <div
              className="h-2 overflow-hidden rounded-full bg-muted"
              role="meter"
              aria-label="AI spend against the monthly budget"
              aria-valuemin={0}
              aria-valuemax={100}
              aria-valuenow={Math.round(share * 100)}
            >
              <div
                className={share >= spend.alertShare ? "h-full bg-destructive" : "h-full bg-primary"}
                style={{ width: `${Math.min(100, share * 100)}%` }}
              />
            </div>
          )}
          {spend.alerted && (
            <p className="trim-y text-xs text-muted-foreground">
              Otto&apos;s owner was sent a DM when spend passed {Math.round(spend.alertShare * 100)}%.
            </p>
          )}
        </div>
        {spend.rows.length > 0 && (
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Feature</TableHead>
                <TableHead className="hidden sm:table-cell">Model</TableHead>
                <TableHead className="w-14 text-end">Calls</TableHead>
                <TableHead className="w-20 text-end">Cost</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {spend.rows.map((row) => (
                <TableRow key={`${row.feature}-${row.model}`}>
                  <TableCell className="font-medium break-words whitespace-normal">
                    {row.label}
                    <span className="block text-xs font-normal text-muted-foreground sm:hidden">
                      {MODEL_LABELS[row.model] ?? row.model}
                    </span>
                  </TableCell>
                  <TableCell className="hidden sm:table-cell">{MODEL_LABELS[row.model] ?? row.model}</TableCell>
                  <TableCell className="text-end tabular-nums">{number.format(row.calls)}</TableCell>
                  <TableCell className="text-end tabular-nums">{usd(row.cost)}</TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        )}
      </CardContent>
    </Card>
  )
}
