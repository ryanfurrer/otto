"use client"

import * as React from "react"
import { useQuery } from "convex/react"
import type { FunctionReturnType } from "convex/server"
import { api } from "@repo/backend/convex/_generated/api"
import { RATING_AREAS } from "@repo/backend/convex/lib/ratings"
import { cn } from "cn"

import { CARD_ACTION_BELOW_ON_PHONES } from "@/components/app/row-actions"
import { Card, CardAction, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card"
import { Skeleton } from "@/components/ui/skeleton"
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table"
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs"

type Trend = FunctionReturnType<typeof api.staff.ratingTrend>
type Area = Trend["areas"][number]
type Change = Trend["changes"][number]

/** Fewer votes than this in a week, and one vote moves the share a lot: the point shows hollow. */
const FEW_VOTES = 5

/** Each area's color, by its place in RATING_AREAS, so it never changes with what else has votes. */
const SERIES = ["var(--series-1)", "var(--series-2)", "var(--series-3)"]
function seriesColor(key: Area["key"]) {
  const i = RATING_AREAS.findIndex((area) => area.key === key)
  return SERIES[i] ?? "var(--muted-foreground)"
}

const number = new Intl.NumberFormat()
const weekDay = new Intl.DateTimeFormat(undefined, { month: "short", day: "numeric", timeZone: "UTC" })
/** "Dec 14" for a YYYY-MM-DD date, read as a calendar date (no timezone shift). */
const dateLabel = (day: string) => weekDay.format(new Date(`${day}T00:00:00Z`))

type Point = { share: number | null; up: number; down: number; votes: number }

function points(area: Area): Point[] {
  return area.weeks.map((week) => {
    const votes = week.up + week.down
    return { share: votes === 0 ? null : Math.round((week.up / votes) * 100), up: week.up, down: week.down, votes }
  })
}

function changeLabel(change: Change) {
  const area = RATING_AREAS.find((a) => a.key === change.area)?.label ?? change.area
  return change.kind === "model"
    ? `${area}: model changed to ${change.model}`
    : `${area}: new prompt (${change.prompt})`
}

/**
 * The share of 👍 per area, week by week, so a drop after a prompt or model change is easy to spot. A chart with
 * a crosshair tooltip, and the same numbers as a table.
 */
export function RatingsTrend() {
  const trend = useQuery(api.staff.ratingTrend, {})
  const [view, setView] = React.useState<"chart" | "table">("chart")

  return (
    <Card>
      <CardHeader className={CARD_ACTION_BELOW_ON_PHONES.header}>
        <CardTitle>Useful by week</CardTitle>
        <CardDescription>
          The share of votes that said 👍, for the last 12 weeks (Monday to Sunday, Chicago time). Votes count toward
          the week the reply was posted.
        </CardDescription>
        <CardAction className={CARD_ACTION_BELOW_ON_PHONES.action}>
          <Tabs value={view} onValueChange={(next) => setView(next as "chart" | "table")}>
            <TabsList aria-label="Show as">
              <TabsTrigger value="chart">Chart</TabsTrigger>
              <TabsTrigger value="table">Table</TabsTrigger>
            </TabsList>
          </Tabs>
        </CardAction>
      </CardHeader>
      <CardContent className="flex flex-col gap-4">
        {!trend ? (
          <Skeleton className="h-64" />
        ) : trend.areas.length === 0 ? (
          <p className="text-sm text-muted-foreground">No votes in the last 12 weeks.</p>
        ) : (
          // The chart stays laid out under the table, so switching views keeps the card's height. The table
          // scrolls in the same space.
          <div className="relative">
            <div className={cn("flex flex-col gap-4", view === "table" && "invisible")} inert={view === "table"}>
              <Legend areas={trend.areas} hasChanges={trend.changes.length > 0} />
              <TrendChart trend={trend} />
              <p className="text-xs text-pretty text-muted-foreground">
                Hollow points have fewer than {FEW_VOTES} votes, so one vote moves them a lot. This week is still going.
              </p>
            </div>
            {view === "table" && (
              <div className="absolute inset-0 *:data-[slot=table-container]:h-full *:data-[slot=table-container]:overflow-y-auto">
                <TrendTable trend={trend} />
              </div>
            )}
          </div>
        )}
      </CardContent>
    </Card>
  )
}

function Legend({ areas, hasChanges }: { areas: Area[]; hasChanges: boolean }) {
  return (
    <ul className="flex flex-wrap gap-x-3 gap-y-1 text-xs text-muted-foreground sm:gap-x-4">
      {areas.map((area) => (
        <li key={area.key} className="flex items-center gap-1.5 whitespace-nowrap">
          <span className="h-0.5 w-3 rounded-full" style={{ background: seriesColor(area.key) }} aria-hidden />
          {area.label}
        </li>
      ))}
      {hasChanges && (
        <li className="flex items-center gap-1.5 whitespace-nowrap">
          {/* The chart's marker, cut to the legend's line height: the same stroke and dashes, one gap. */}
          <svg width="12" height="16" aria-hidden className="shrink-0">
            <line
              x1="6"
              x2="6"
              y1="0"
              y2="16"
              stroke="var(--muted-foreground)"
              strokeWidth="1.5"
              strokeDasharray="6 4"
            />
          </svg>
          {/* "Change" on phones, so the legend stays on one line there. The tooltip and table say which. */}
          <span className="sm:hidden">Change</span>
          <span className="hidden sm:inline">Prompt or model change</span>
        </li>
      )}
    </ul>
  )
}

/** The chart's width, following its container. */
function useWidth() {
  const ref = React.useRef<HTMLDivElement>(null)
  const [width, setWidth] = React.useState(0)
  React.useLayoutEffect(() => {
    const element = ref.current
    if (!element) return
    setWidth(element.clientWidth)
    const observer = new ResizeObserver(([entry]) => setWidth(entry.contentRect.width))
    observer.observe(element)
    return () => observer.disconnect()
  }, [])
  return [ref, width] as const
}

const PLOT_HEIGHT = 200
const AXIS_BAND = 28
const TOP = 10
const LEFT = 40
/** Room for the direct labels at the end of each line, on wide screens. */
const LABEL_ROOM = 104
const WIDE = 520

function TrendChart({ trend }: { trend: Trend }) {
  const [ref, width] = useWidth()
  const [active, setActive] = React.useState<number | null>(null)
  const tipRef = React.useRef<HTMLDivElement>(null)
  const [tipSize, setTipSize] = React.useState({ width: 0, height: 0 })
  const weeks = trend.weeks
  const series = trend.areas.map((area) => ({ area, points: points(area), color: seriesColor(area.key) }))

  const y = (share: number) => TOP + PLOT_HEIGHT - (share / 100) * PLOT_HEIGHT

  // Direct labels in the right margin, level with each line's last point, on wide screens, unless they'd sit on
  // top of each other.
  const ends = series.flatMap((s) => {
    const last = s.points.findLastIndex((p) => p.share !== null)
    return last < 0 ? [] : [{ key: s.area.key, label: s.area.label, share: s.points[last].share!, i: last }]
  })
  const endsApart = ends.every((a, i) => ends.slice(i + 1).every((b) => Math.abs(y(a.share) - y(b.share)) >= 14))
  const wide = width >= WIDE
  const showEnds = wide && endsApart

  // Without direct labels, the plot runs to the edge, leaving room for half of the last week's label.
  const right = showEnds ? LABEL_ROOM : wide ? 24 : 12
  const plotWidth = Math.max(0, width - LEFT - right)
  const step = weeks.length > 1 ? plotWidth / (weeks.length - 1) : 0
  const x = (i: number) => LEFT + (weeks.length > 1 ? i * step : plotWidth / 2)
  const height = TOP + PLOT_HEIGHT + AXIS_BAND

  // Week labels: as many as fit, always ending on this week.
  const every = Math.max(1, Math.ceil((weeks.length * 48) / Math.max(plotWidth, 1)))
  const tickWeeks = weeks.map((_, i) => i).filter((i) => (weeks.length - 1 - i) % every === 0)

  // A change sits on its week's point, so it reads as part of that week. Placing it on the exact day put a
  // Tuesday change just left of the week's point, where it read as the week before. The tooltip and the table
  // give the exact day.
  const changeX = (change: Change) => x(weeks.indexOf(change.week))

  // Measure the tooltip before it paints, so it can be placed where it covers the fewest points.
  React.useLayoutEffect(() => {
    const element = tipRef.current
    if (!element) return
    const next = { width: element.offsetWidth, height: element.offsetHeight }
    setTipSize((size) => (size.width === next.width && size.height === next.height ? size : next))
  }, [active, width])

  const tipAt =
    active === null
      ? null
      : placeTooltip({
          anchor: x(active),
          size: tipSize,
          width,
          plot: { top: TOP, bottom: TOP + PLOT_HEIGHT },
          points: series.flatMap((s) =>
            s.points.flatMap((p, i) => (p.share === null ? [] : [{ x: x(i), y: y(p.share), hovered: i === active }]))
          ),
        })

  const pick = (clientX: number, rect: DOMRect) => {
    const at = clientX - rect.left
    const i = Math.round((at - LEFT) / Math.max(step, 1))
    setActive(Math.min(weeks.length - 1, Math.max(0, i)))
  }

  const onKeyDown = (event: React.KeyboardEvent) => {
    if (event.key === "ArrowLeft") setActive((i) => Math.max(0, (i ?? weeks.length) - 1))
    else if (event.key === "ArrowRight") setActive((i) => Math.min(weeks.length - 1, (i ?? -1) + 1))
    else if (event.key === "Home") setActive(0)
    else if (event.key === "End") setActive(weeks.length - 1)
    else if (event.key === "Escape") setActive(null)
    else return
    event.preventDefault()
  }

  return (
    <div ref={ref} className="relative w-full" style={{ height }}>
      {width > 0 && (
        <svg
          width={width}
          height={height}
          role="img"
          aria-label="Share of 👍 by week per area. Use the arrow keys to read each week, or switch to Table."
          tabIndex={0}
          className="block touch-pan-y overflow-visible rounded-sm outline-none focus-visible:ring-[3px] focus-visible:ring-ring/50"
          onPointerMove={(event) => pick(event.clientX, event.currentTarget.getBoundingClientRect())}
          onPointerDown={(event) => pick(event.clientX, event.currentTarget.getBoundingClientRect())}
          onPointerLeave={(event) => event.pointerType === "mouse" && setActive(null)}
          onBlur={() => setActive(null)}
          onKeyDown={onKeyDown}
        >
          {/* Grid and y axis: 0 to 100%. */}
          {[0, 25, 50, 75, 100].map((tick) => (
            <g key={tick}>
              <line
                x1={LEFT}
                x2={LEFT + plotWidth}
                y1={y(tick)}
                y2={y(tick)}
                stroke="var(--border)"
                strokeWidth={1}
                shapeRendering="crispEdges"
              />
              <text
                x={LEFT - 8}
                y={y(tick)}
                dy="0.32em"
                textAnchor="end"
                className="fill-muted-foreground text-[11px] tabular-nums"
              >
                {tick}%
              </text>
            </g>
          ))}
          {tickWeeks.map((i) => (
            <text
              key={weeks[i]}
              x={x(i)}
              y={TOP + PLOT_HEIGHT + 18}
              textAnchor={i === weeks.length - 1 && !wide ? "end" : "middle"}
              className="fill-muted-foreground text-[11px] tabular-nums"
            >
              {dateLabel(weeks[i])}
            </text>
          ))}

          {/* Prompt and model changes: under the lines. */}
          {trend.changes.map((change) => (
            <line
              key={`${change.area}/${change.prompt}/${change.model}`}
              x1={changeX(change)}
              x2={changeX(change)}
              y1={TOP}
              y2={TOP + PLOT_HEIGHT}
              stroke="var(--muted-foreground)"
              strokeWidth={1.5}
              strokeDasharray="6 4"
            />
          ))}

          {/* Crosshair. */}
          {active !== null && (
            <line
              x1={x(active)}
              x2={x(active)}
              y1={TOP}
              y2={TOP + PLOT_HEIGHT}
              stroke="var(--foreground)"
              strokeOpacity={0.35}
              strokeWidth={1}
              shapeRendering="crispEdges"
            />
          )}

          {series.map((s) => (
            <g key={s.area.key}>
              <path
                d={linePath(s.points, x, y)}
                fill="none"
                stroke={s.color}
                strokeWidth={2}
                strokeLinejoin="round"
                strokeLinecap="round"
              />
              {s.points.map((p, i) => {
                if (p.share === null) return null
                const r = active === i ? 5 : 4
                // Enough votes: filled, with a 2px ring in the card color so it stays clear where lines cross.
                // Few votes: hollow and faded.
                return p.votes < FEW_VOTES ? (
                  <circle
                    key={i}
                    cx={x(i)}
                    cy={y(p.share)}
                    r={r}
                    fill="var(--card)"
                    stroke={s.color}
                    strokeWidth={1.5}
                    opacity={0.7}
                  />
                ) : (
                  <circle
                    key={i}
                    cx={x(i)}
                    cy={y(p.share)}
                    r={r}
                    fill={s.color}
                    stroke="var(--card)"
                    strokeWidth={4}
                    paintOrder="stroke"
                  />
                )
              })}
            </g>
          ))}

          {showEnds &&
            ends.map((end) => (
              <text
                key={end.key}
                x={LEFT + plotWidth + 10}
                y={y(end.share)}
                dy="0.32em"
                className="fill-foreground text-xs"
              >
                {end.label} <tspan className="fill-muted-foreground tabular-nums">{end.share}%</tspan>
              </text>
            ))}
        </svg>
      )}
      {active !== null && tipAt && width > 0 && (
        <WeekTooltip ref={tipRef} trend={trend} index={active} at={tipAt} series={series} />
      )}
    </div>
  )
}

/** The line through each week with votes. A week without votes breaks it, rather than drawing a guess. */
function linePath(points: Point[], x: (i: number) => number, y: (share: number) => number) {
  let d = ""
  let pen = false
  points.forEach((p, i) => {
    if (p.share === null) {
      pen = false
      return
    }
    d += `${pen ? "L" : "M"}${x(i)},${y(p.share)}`
    pen = true
  })
  return d
}

/**
 * Where the tooltip goes: beside the crosshair, on the side with more room first, at the top or bottom of the
 * plot, whichever covers the fewest points. Covering the hovered week's own points counts most, and ties go to
 * the end farther from them.
 */
function placeTooltip({
  anchor,
  size,
  width,
  plot,
  points,
}: {
  anchor: number
  size: { width: number; height: number }
  width: number
  plot: { top: number; bottom: number }
  points: { x: number; y: number; hovered: boolean }[]
}) {
  const GAP = 12
  const PAD = 6
  const clampLeft = (left: number) => Math.max(0, Math.min(width - size.width, left))
  const rightSide = clampLeft(anchor + GAP)
  const leftSide = clampLeft(anchor - GAP - size.width)
  const sides = width - anchor >= anchor ? [rightSide, leftSide] : [leftSide, rightSide]

  const hovered = points.filter((p) => p.hovered)
  const middle = hovered.length ? hovered.reduce((sum, p) => sum + p.y, 0) / hovered.length : plot.top
  const topEnd = plot.top
  const bottomEnd = Math.max(plot.top, plot.bottom - size.height)
  const ends =
    Math.abs(middle - topEnd) >= Math.abs(middle - (bottomEnd + size.height))
      ? [topEnd, bottomEnd]
      : [bottomEnd, topEnd]

  let best = { left: sides[0], top: ends[0] }
  let bestCost = Infinity
  for (const left of sides) {
    for (const top of ends) {
      const cost = points.reduce((sum, p) => {
        const inside =
          p.x >= left - PAD && p.x <= left + size.width + PAD && p.y >= top - PAD && p.y <= top + size.height + PAD
        return inside ? sum + (p.hovered ? 10 : 1) : sum
      }, 0)
      if (cost < bestCost) {
        best = { left, top }
        bestCost = cost
      }
    }
  }
  return best
}

function WeekTooltip({
  ref,
  trend,
  index,
  at,
  series,
}: {
  ref: React.Ref<HTMLDivElement>
  trend: Trend
  index: number
  at: { left: number; top: number }
  series: { area: Area; points: Point[]; color: string }[]
}) {
  const week = trend.weeks[index]
  const thisWeek = index === trend.weeks.length - 1
  const changes = trend.changes.filter((change) => change.week === week)
  return (
    <div
      ref={ref}
      role="status"
      className="pointer-events-none absolute z-10 flex w-max max-w-56 flex-col gap-2 rounded-md border bg-popover px-3 py-2 text-xs text-popover-foreground shadow-md"
      style={at}
    >
      <span className="font-medium">
        Week of {dateLabel(week)}
        {thisWeek && <span className="font-normal text-muted-foreground"> (so far)</span>}
      </span>
      <ul className="flex flex-col gap-1">
        {series.map((s) => {
          const p = s.points[index]
          return (
            <li key={s.area.key} className="flex items-center gap-2">
              <span className="h-0.5 w-3 shrink-0 rounded-full" style={{ background: s.color }} aria-hidden />
              <span className="font-semibold tabular-nums">{p.share === null ? "None" : `${p.share}%`}</span>
              <span className="text-muted-foreground">
                {s.area.label} ({p.votes === 1 ? "1 vote" : `${number.format(p.votes)} votes`})
              </span>
            </li>
          )
        })}
      </ul>
      {changes.length > 0 && (
        <ul className="flex flex-col gap-0.5 border-t pt-2 text-muted-foreground">
          {changes.map((change) => (
            <li key={`${change.area}/${change.prompt}/${change.model}`}>
              {dateLabel(change.day)}: {changeLabel(change)}
            </li>
          ))}
        </ul>
      )}
    </div>
  )
}

/** The same numbers as the chart, newest week first. */
function TrendTable({ trend }: { trend: Trend }) {
  const rows = trend.weeks.map((week, i) => ({ week, i })).reverse()
  const series = trend.areas.map((area) => ({ area, points: points(area) }))
  return (
    <Table>
      <TableHeader className="sticky top-0 z-10 bg-card shadow-[inset_0_-1px_0_var(--border)]">
        <TableRow>
          <TableHead>Week of</TableHead>
          {series.map((s) => (
            <TableHead key={s.area.key} className="text-end">
              {s.area.label}
            </TableHead>
          ))}
        </TableRow>
      </TableHeader>
      <TableBody>
        {rows.map(({ week, i }) => {
          const changes = trend.changes.filter((change) => change.week === week)
          return (
            <TableRow key={week}>
              <TableCell className="whitespace-normal">
                <div className="flex flex-col gap-0.5">
                  <span>
                    {dateLabel(week)}
                    {i === trend.weeks.length - 1 && <span className="text-muted-foreground"> (so far)</span>}
                  </span>
                  {changes.map((change) => (
                    <span
                      key={`${change.area}/${change.prompt}/${change.model}`}
                      className="text-xs text-muted-foreground"
                    >
                      {dateLabel(change.day)}: {changeLabel(change)}
                    </span>
                  ))}
                </div>
              </TableCell>
              {series.map((s) => {
                const p = s.points[i]
                return (
                  <TableCell key={s.area.key} className="text-end align-top tabular-nums">
                    {p.share === null ? (
                      <span className="text-muted-foreground">No votes</span>
                    ) : (
                      <span className={cn(p.votes < FEW_VOTES && "text-muted-foreground")}>
                        {p.share}% <span className="text-muted-foreground">of {number.format(p.votes)}</span>
                      </span>
                    )}
                  </TableCell>
                )
              })}
            </TableRow>
          )
        })}
      </TableBody>
    </Table>
  )
}
