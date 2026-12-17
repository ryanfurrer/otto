"use client"

import * as React from "react"
import { useQuery } from "convex/react"
import type { FunctionReturnType } from "convex/server"
import { api } from "@repo/backend/convex/_generated/api"

import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card"
import { Empty, EmptyDescription, EmptyHeader, EmptyMedia, EmptyTitle } from "@/components/ui/empty"
import { Icon } from "@/components/ui/icon"
import { Analytics01Icon } from "@hugeicons/core-free-icons"
import { Skeleton } from "@/components/ui/skeleton"
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table"

type Usage = FunctionReturnType<typeof api.staff.usage>
type Feature = Usage["features"][number]

const KINDS = [
  { key: "feature", title: "Features", description: "Things Otto did, however they were started." },
  { key: "command", title: "Slash commands", description: "Tracker commands are counted together." },
  { key: "app", title: "Apps menu", description: "Right-click a message, then Apps." },
  { key: "mention", title: "@Otto", description: "Messages that mention Otto." },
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
  if (prefix === "mention") return name === "other" ? "@Otto (anything else)" : `@Otto ${name}`
  return feature.charAt(0).toUpperCase() + feature.slice(1)
}

const number = new Intl.NumberFormat()

/** How much each command and feature is used, across every server. Counts only, never who. */
export default function UsagePage() {
  const usage = useQuery(api.staff.usage)

  if (!usage) {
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
          <EmptyDescription>Counts show up here as people use Otto. Days are in UTC.</EmptyDescription>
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
        Counts across every server, by UTC day. Who used what isn&apos;t kept.
      </p>
      <div className="grid grid-cols-3 gap-3">
        <Stat label="Features today" value={sum((f) => f.today)} />
        <Stat label="Features, 7 days" value={sum((f) => f.week)} />
        <Stat label="Features, 30 days" value={sum((f) => f.month)} />
      </div>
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
        <div key={days[i]} title={`${days[i]}: ${number.format(count)}`} className="flex h-full flex-1 items-end">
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
