"use client"

import * as React from "react"
import { useQuery } from "convex/react"
import { api } from "@repo/backend/convex/_generated/api"
import type { FunctionReturnType } from "convex/server"

import { EmojiGlyph } from "@/components/app/emoji"
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card"
import { Skeleton } from "@/components/ui/skeleton"
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group"

type Period = "week" | "month" | "all"
type Top = NonNullable<FunctionReturnType<typeof api.emojiStats.top>>

const PERIODS: { value: Period; label: string }[] = [
  { value: "week", label: "Week" },
  { value: "month", label: "Month" },
  { value: "all", label: "All time" },
]

/** "Most-used reactions" on a Server Hub, for anyone who can see the server's leaderboards. */
export function HubTopReactions({ guildId }: { guildId: string }) {
  const [period, setPeriod] = React.useState<Period>("week")
  const top = useQuery(api.emojiStats.top, { guildId, period })
  if (top === null) return null
  return <TopReactionsCard top={top} period={period} onPeriodChange={setPeriod} />
}

/** The same card on a server's manage dashboard. */
export function ManageTopReactions({ guildId }: { guildId: string }) {
  const [period, setPeriod] = React.useState<Period>("week")
  const top = useQuery(api.emojiStats.topForManager, { guildId, period })
  return <TopReactionsCard top={top} period={period} onPeriodChange={setPeriod} />
}

/**
 * The server's most-used reactions as a ranked list: each emoji, its count as
 * text, and a thin bar for its share of the top one. One series, so the bars
 * are a single gray and the counts carry the numbers (no hover needed).
 */
function TopReactionsCard({
  top,
  period,
  onPeriodChange,
}: {
  top: Top | undefined
  period: Period
  onPeriodChange: (period: Period) => void
}) {
  const max = Math.max(1, ...(top?.emojis.map((e) => e.count) ?? []))
  return (
    <Card>
      <CardHeader>
        <CardTitle>Most-used reactions</CardTitle>
        <CardDescription>{top ? `${top.label}, every reaction counted` : "Every reaction counted"}</CardDescription>
      </CardHeader>
      <CardContent>
        <ToggleGroup
          className="mb-4"
          variant="outline"
          size="sm"
          value={[period]}
          onValueChange={(value) => {
            const next = value[0] as Period | undefined
            if (next) onPeriodChange(next)
          }}
        >
          {PERIODS.map((p) => (
            <ToggleGroupItem key={p.value} value={p.value}>
              {p.label}
            </ToggleGroupItem>
          ))}
        </ToggleGroup>
        {top === undefined ? (
          <Skeleton className="h-40" />
        ) : top.emojis.length === 0 ? (
          <p className="py-6 text-center text-sm text-muted-foreground">No reactions counted yet.</p>
        ) : (
          <ol className="flex flex-col gap-2">
            {top.emojis.map((emoji, i) => (
              <li key={emoji.emoji} className="grid grid-cols-[1.25rem_1.75rem_1fr_auto] items-center gap-2 text-sm">
                <span className="text-muted-foreground tabular-nums">{i + 1}</span>
                <EmojiGlyph display={emoji.display} imageUrl={emoji.imageUrl} className="size-6 text-xl" />
                <span className="h-2 bg-muted" aria-hidden>
                  <span
                    className="block h-full rounded-e-sm bg-chart-2"
                    style={{ width: `${Math.max(2, (emoji.count / max) * 100)}%` }}
                  />
                </span>
                <span className="text-end font-medium tabular-nums">{emoji.count.toLocaleString()}</span>
              </li>
            ))}
          </ol>
        )}
      </CardContent>
    </Card>
  )
}
