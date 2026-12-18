"use client"

import * as React from "react"
import { usePathname, useRouter, useSearchParams } from "next/navigation"
import { useQuery } from "convex/react"
import { api } from "@repo/backend/convex/_generated/api"
import { Icon } from "@/components/ui/icon"
import { ArrowLeft01Icon, ArrowRight01Icon, RankingIcon } from "@hugeicons/core-free-icons"

import { EmojiGlyph } from "@/components/app/emoji"
import { UserAvatar } from "@/components/app/guild-avatar"
import { Button } from "@/components/ui/button"
import { Card, CardAction, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card"
import { Empty, EmptyDescription, EmptyHeader, EmptyMedia, EmptyTitle } from "@/components/ui/empty"
import { Skeleton } from "@/components/ui/skeleton"
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table"
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs"
import { ScrollRow } from "@/components/app/scroll-row"
import { PERIODS, shiftBucket, type Period } from "@/lib/periods"

type TrackerEmoji = { emoji: string; emojiDisplay: string; emojiImageUrl?: string }
type Tracker = {
  key: string
  name: string
  description?: string
  emojiDisplay: string
  emojiImageUrl?: string
  /** What it counts. Older callers leave it out. */
  kind?: string
  /** Every emoji a reaction or emoji use tracker counts. */
  emojis?: TrackerEmoji[]
}

const MEDALS = ["🥇", "🥈", "🥉"]

/** A tracker's name led by its emoji, for plain-text spots (custom emoji can't render there). */
export function trackerLabel(t: { name: string; emojiDisplay: string }) {
  return t.emojiDisplay.startsWith("<") ? t.name : `${t.emojiDisplay} ${t.name}`
}

/** A phrase tracker's phrases for a sentence: "ayo wtf" or "bruh". */
export function phraseList(phrases: string[]) {
  return phrases.map((p) => `"${p}"`).join(" or ")
}

/** "🙌 👏 reactions", or just "reactions" when it uses server emoji (they'd show as code in text). */
export function reactionsText(t: { emojis: { emojiDisplay: string }[] }) {
  const displays = t.emojis.map((e) => e.emojiDisplay)
  return displays.some((d) => d.startsWith("<")) ? "reactions" : `${displays.join(" ")} reactions`
}

/** "messages with 💀 or 😭", or "messages with its emoji" when it uses server emoji. */
export function usesText(t: { emojis: { emojiDisplay: string }[] }) {
  const displays = t.emojis.map((e) => e.emojiDisplay)
  return displays.some((d) => d.startsWith("<")) ? "messages with its emoji" : `messages with ${displays.join(" or ")}`
}

/** What a tracker counts, for a sentence: "every \"ayo wtf\"", "🙌 reactions", "messages with 💀" or "soundboard sounds". */
export function countedText(t: { kind: string; phrases: string[]; emojis: { emojiDisplay: string }[] }) {
  if (t.kind === "phrase") return `every ${phraseList(t.phrases)}`
  if (t.kind === "emojiUse") return usesText(t)
  if (t.kind === "soundboard") return "soundboard sounds"
  return reactionsText(t)
}

/**
 * Tracker picker + period tabs + ranked table. Used by the dashboard and the public page.
 * The tracker and period live in the URL (`?tracker=kudos&period=week`), so links
 * from Discord open the right board and the page can be shared as-is.
 */
export function LeaderboardView(props: { guildId: string; trackers: Tracker[] }) {
  return (
    <React.Suspense fallback={<Skeleton className="h-96" />}>
      <LeaderboardViewInner {...props} />
    </React.Suspense>
  )
}

function LeaderboardViewInner({ guildId, trackers }: { guildId: string; trackers: Tracker[] }) {
  const router = useRouter()
  const pathname = usePathname()
  const searchParams = useSearchParams()
  const trackerKey = searchParams.get("tracker")
  const periodParam = searchParams.get("period")
  const period: Period = PERIODS.some((p) => p.value === periodParam) ? (periodParam as Period) : "all"
  /** undefined = the current period; otherwise any date inside the shown period. */
  const [date, setDate] = React.useState<string | undefined>(undefined)

  const setParams = (changes: { tracker?: string; period?: Period }) => {
    const params = new URLSearchParams(searchParams.toString())
    for (const [key, value] of Object.entries(changes)) params.set(key, value)
    router.replace(`${pathname}?${params.toString()}`, { scroll: false })
    setDate(undefined)
  }

  const tracker = trackers.find((t) => t.key === trackerKey) ?? trackers[0]
  const board = useQuery(
    api.leaderboards.get,
    tracker ? { guildId, tracker: tracker.key, period, date, limit: 25 } : "skip"
  )

  // Trackers that count more than one emoji show which, and each row's breakdown.
  const emojis = board?.tracker.emojis ?? tracker?.emojis ?? []
  const breakdown = emojis.length > 1
  // One person reacting with two of the emoji counts once in the total.
  const overlaps =
    breakdown &&
    board?.entries.some((e) => (e.emojis ?? []).reduce((sum, x) => sum + x.count, 0) > e.count)

  if (!tracker) {
    return (
      <Empty className="border">
        <EmptyHeader>
          <EmptyMedia variant="icon">
            <Icon icon={RankingIcon} />
          </EmptyMedia>
          <EmptyTitle>No trackers yet</EmptyTitle>
          <EmptyDescription>Once a tracker exists, its leaderboard shows up here.</EmptyDescription>
        </EmptyHeader>
      </Empty>
    )
  }

  return (
    <div className="flex flex-col gap-4">
      {trackers.length > 1 && (
        <TrackerTabs trackers={trackers} value={tracker.key} onChange={(key) => setParams({ tracker: key })} />
      )}
      <Tabs value={period} onValueChange={(v) => setParams({ period: v as Period })}>
        <TabsList>
          {PERIODS.map((p) => (
            <TabsTrigger key={p.value} value={p.value}>
              {p.label}
            </TabsTrigger>
          ))}
        </TabsList>
      </Tabs>

      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2">
            <EmojiGlyph display={tracker.emojiDisplay} imageUrl={tracker.emojiImageUrl} className="size-5" />
            {tracker.name}
          </CardTitle>
          <CardDescription className="flex flex-col gap-1">
            {tracker.description && <span className="text-foreground">{tracker.description}</span>}
            {breakdown && (
              <span className="flex flex-wrap items-center gap-1.5">
                Counts
                {emojis.map((e) => (
                  <EmojiGlyph key={e.emoji} display={e.emojiDisplay} imageUrl={e.emojiImageUrl} className="size-4" />
                ))}
              </span>
            )}
            <span>{board ? board.label : "Loading…"}</span>
          </CardDescription>
          {period !== "all" && board && (
            <CardAction className="flex gap-1">
              <Button
                variant="outline"
                size="icon"
                aria-label="Previous period"
                onClick={() => setDate(shiftBucket(period, board.bucket, -1))}
              >
                <Icon icon={ArrowLeft01Icon} />
              </Button>
              <Button
                variant="outline"
                size="icon"
                aria-label="Next period"
                disabled={date === undefined}
                onClick={() => {
                  const next = shiftBucket(period, board.bucket, 1)
                  const afterNext = next && shiftBucket(period, next, 1)
                  const today = new Date().toISOString().slice(0, 10)
                  // Stepping into the current period: follow "now" again.
                  setDate(afterNext && afterNext > today ? undefined : next)
                }}
              >
                <Icon icon={ArrowRight01Icon} />
              </Button>
            </CardAction>
          )}
        </CardHeader>
        <CardContent>
          {!board ? (
            <div className="flex flex-col gap-2">
              <Skeleton className="h-10" />
              <Skeleton className="h-10" />
              <Skeleton className="h-10" />
            </div>
          ) : board.entries.length === 0 ? (
            <p className="py-6 text-center text-sm text-muted-foreground">Nobody yet for this period.</p>
          ) : (
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead className="w-12">#</TableHead>
                  <TableHead>Member</TableHead>
                  <TableHead className="text-end">
                    {breakdown || board.tracker.kind === "soundboard" ? "Total" : "Count"}
                  </TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {board.entries.map((entry) => (
                  <TableRow key={entry.userId}>
                    <TableCell className="font-medium tabular-nums">
                      {MEDALS[entry.rank - 1] ? (
                        <EmojiGlyph display={MEDALS[entry.rank - 1]} className="size-5" />
                      ) : (
                        entry.rank
                      )}
                    </TableCell>
                    <TableCell>
                      <div className="flex items-center gap-2">
                        <UserAvatar name={entry.displayName} avatarUrl={entry.avatarUrl} className="size-7" />
                        <div className="flex min-w-0 flex-col gap-0.5">
                          <div className="flex min-w-0 items-center gap-2">
                            <span className="truncate">{entry.displayName}</span>
                            {entry.username && (
                              <span className="hidden truncate text-muted-foreground sm:inline">@{entry.username}</span>
                            )}
                          </div>
                          {breakdown && entry.emojis && (
                            <EmojiBreakdown emojis={emojis} counts={entry.emojis} />
                          )}
                          {"sounds" in entry && <SoundBreakdown sounds={entry.sounds} />}
                        </div>
                      </div>
                    </TableCell>
                    <TableCell className="text-end font-medium tabular-nums">{entry.count}</TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          )}
          {overlaps && (
            <p className="mt-3 text-xs text-muted-foreground">
              {(board?.tracker.kind ?? tracker.kind) === "emojiUse"
                ? "A message using more than one of these counts once in the total."
                : "Someone reacting with more than one of these on a message counts once in the total."}
            </p>
          )}
        </CardContent>
      </Card>
    </div>
  )
}

/** How many times each of a tracker's emoji was used, in the tracker's order. Unused ones are left out. */
function EmojiBreakdown({ emojis, counts }: { emojis: TrackerEmoji[]; counts: { emoji: string; count: number }[] }) {
  const byEmoji = new Map(counts.map((c) => [c.emoji, c.count]))
  const used = emojis.filter((e) => (byEmoji.get(e.emoji) ?? 0) > 0)
  if (used.length === 0) return null
  return (
    <ul className="flex flex-wrap gap-x-3 gap-y-0.5 text-xs text-muted-foreground" aria-label="By emoji">
      {used.map((e) => (
        <li key={e.emoji} className="flex items-center gap-1 tabular-nums">
          <EmojiGlyph display={e.emojiDisplay} imageUrl={e.emojiImageUrl} className="size-3.5" />
          {byEmoji.get(e.emoji)}
        </li>
      ))}
    </ul>
  )
}

/**
 * The sounds someone played most, as each sound's emoji (or its name without
 * one) and count. Sounds from other servers come last, as one "Other sounds".
 */
function SoundBreakdown({ sounds }: { sounds: { id: string; name: string; emoji?: string; count: number }[] }) {
  if (sounds.length === 0) return null
  return (
    <ul className="flex flex-wrap gap-x-3 gap-y-0.5 text-xs text-muted-foreground" aria-label="By sound">
      {sounds.map((s) => (
        <li key={s.id} className="flex items-center gap-1 tabular-nums" title={s.emoji ? s.name : undefined}>
          {s.emoji ? (
            <>
              <EmojiGlyph display={s.emoji} className="size-3.5" />
              <span className="sr-only">{s.name}</span>
            </>
          ) : (
            <span className="truncate">{s.name}</span>
          )}
          {s.count}
        </li>
      ))}
    </ul>
  )
}

/** One row of tabs, one per tracker, that scrolls sideways when they don't all fit. */
function TrackerTabs({
  trackers,
  value,
  onChange,
}: {
  trackers: Tracker[]
  value: string
  onChange: (key: string) => void
}) {
  return (
    <Tabs value={value} onValueChange={(v) => onChange(v as string)} className="border-b">
      <ScrollRow activeKey={value} className="pb-[5px]">
        <TabsList variant="line" aria-label="Tracker" className="gap-4 px-0">
          {trackers.map((t) => (
            <TabsTrigger key={t.key} value={t.key} className="flex-none border-x-0 px-0">
              <EmojiGlyph display={t.emojiDisplay} imageUrl={t.emojiImageUrl} className="size-4" />
              {t.name}
            </TabsTrigger>
          ))}
        </TabsList>
      </ScrollRow>
    </Tabs>
  )
}
