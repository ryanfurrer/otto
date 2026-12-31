"use client"

import * as React from "react"
import Link from "next/link"
import { cn } from "cn"
import { usePathname, useSearchParams } from "next/navigation"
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
import { TEXT_LINK } from "@/components/app/links"
import { ErrorBoundary } from "@/components/app/error-boundary"
import { MatchupBoard, MatchupWorth, type Matchup } from "@/components/app/matchup-board"
import { LineTabsRow } from "@/components/app/line-tabs"
import { UPDATING_TEXT, UpdatingSpinner } from "@/components/app/updating"
import { useHoldScroll } from "@/hooks/use-hold-scroll"
import { shownEmojiTotals } from "@/lib/emoji-totals"
import { PERIODS, shiftBucket, type Period } from "@/lib/periods"
import { useKeepWhileLoading } from "@/lib/use-keep-while-loading"
import { useMatchupBoard } from "@/lib/use-matchups"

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
  /** Reaction trackers: there's also a "Top reactors" view, ranking who reacts the most. */
  showTopReactors?: boolean
  /** Soundboard trackers: there's also a "Top sounds" view, ranking the sounds played the most. */
  showTopSounds?: boolean
}

/**
 * Who got the most ("Top"), (reaction trackers that show it) who reacted the
 * most ("Top reactors"), or (soundboard trackers) the sounds played the most ("Top sounds").
 */
type View = "top" | "reactors" | "sounds"

const MEDALS = ["🥇", "🥈", "🥉"]

/** A tracker's name led by its emoji, for plain-text spots (custom emoji can't render there). */
export function trackerLabel(t: { name: string; emojiDisplay: string }) {
  return t.emojiDisplay.startsWith("<") ? t.name : `${t.emojiDisplay} ${t.name}`
}

/** A phrase tracker's phrases for a sentence: "ayo wtf" or "bruh". */
export function phraseList(phrases: string[]) {
  return phrases.map((p) => `"${p}"`).join(" or ")
}

/**
 * What a phrase tracker counts, after "Count": every "ayo wtf" or "bruh",
 * every message matching /bru+h/, or both joined with "and".
 */
export function phraseCountText(t: { phrases: string[]; pattern: string | null }) {
  const parts = [
    t.phrases.length > 0 ? `every ${phraseList(t.phrases)}` : "",
    t.pattern ? `every message matching /${t.pattern}/` : "",
  ]
  return parts.filter(Boolean).join(", and ")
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

/**
 * What a tracker counts, for a sentence: "every \"ayo wtf\"" (and "every
 * message matching /bru+h/" with a pattern), "🙌 reactions", "messages with 💀"
 * or "soundboard sounds".
 */
export function countedText(t: {
  kind: string
  phrases: string[]
  pattern?: string | null
  emojis: { emojiDisplay: string }[]
}) {
  if (t.kind === "phrase") return phraseCountText({ phrases: t.phrases, pattern: t.pattern ?? null })
  if (t.kind === "emojiUse") return usesText(t)
  if (t.kind === "soundboard") return "soundboard sounds"
  return reactionsText(t)
}

const BOARD_FAILED = (
  <p className="text-sm text-muted-foreground">
    This matchup couldn&apos;t load. Refresh the page to try again, or pick another leaderboard.
  </p>
)

/**
 * Tracker picker + period tabs + ranked table. Used by the dashboard and the public page.
 * The tracker, period and view live in the URL (`?tracker=kudos&period=week&view=reactors`),
 * so links from Discord open the right board and the page can be shared as-is.
 *
 * `settingsHref` (the dashboard) links a reaction tracker's board to its settings
 * while "Show top reactors" is off there.
 */
export function LeaderboardView(props: {
  guildId: string
  trackers: Tracker[]
  matchups: Matchup[]
  settingsHref?: (trackerKey: string) => string
}) {
  return (
    <React.Suspense fallback={<Skeleton className="h-96" />}>
      <LeaderboardViewInner {...props} />
    </React.Suspense>
  )
}

function LeaderboardViewInner({
  guildId,
  trackers,
  matchups,
  settingsHref,
}: {
  guildId: string
  trackers: Tracker[]
  matchups: Matchup[]
  settingsHref?: (trackerKey: string) => string
}) {
  const pathname = usePathname()
  const searchParams = useSearchParams()
  const trackerKey = searchParams.get("tracker")
  const periodParam = searchParams.get("period")
  const period: Period = PERIODS.some((p) => p.value === periodParam) ? (periodParam as Period) : "all"
  /** undefined = the current period; otherwise any date inside the shown period. */
  const [date, setDate] = React.useState<string | undefined>(undefined)

  const setParams = (changes: { tracker?: string; period?: Period; view?: View }) => {
    const params = new URLSearchParams(searchParams.toString())
    for (const [key, value] of Object.entries(changes)) params.set(key, value)
    window.history.replaceState(null, "", `${pathname}?${params.toString()}`)
    setDate(undefined)
  }

  const matchup = matchups.find((m) => m.key === trackerKey)
  const tracker = matchup ? undefined : (trackers.find((t) => t.key === trackerKey) ?? trackers[0])
  // An old link can ask for "reactors" after it's turned off: show the usual board then.
  const viewParam = searchParams.get("view")
  const view: View =
    tracker?.showTopReactors && viewParam === "reactors"
      ? "reactors"
      : tracker?.showTopSounds && viewParam === "sounds"
        ? "sounds"
        : "top"
  const { board: latestMatchup, failed: matchupFailed } = useMatchupBoard(
    matchup ? { guildId, matchup: matchup.key, period, date, limit: 25 } : "skip"
  )
  const latestTracker = useQuery(
    api.leaderboards.get,
    tracker ? { guildId, tracker: tracker.key, period, date, limit: 25, view } : "skip"
  )
  const {
    data: latest,
    shownFor: shown,
    updating,
  } = useKeepWhileLoading(matchup ? latestMatchup : latestTracker, { tracker, matchup, period, view })
  useHoldScroll(latest)
  const matchupBoard = latest && "matchup" in latest ? latest : undefined
  const board = latest && "tracker" in latest ? latest : undefined
  const shownItem = shown.matchup ?? shown.tracker

  // Trackers that count more than one emoji show which, and each row's breakdown.
  const emojis = board?.tracker.emojis ?? shown.tracker?.emojis ?? []
  const breakdown = emojis.length > 1
  // Each emoji's uses across everyone in this period, like the tracker page's line.
  // None for a board without totals, like a period from before a second emoji.
  const emojiTotals = shownEmojiTotals(emojis.length, board?.emojiTotals)
  // One person reacting with two of the emoji counts once in the total.
  const overlaps =
    breakdown && board?.entries.some((e) => (e.emojis ?? []).reduce((sum, x) => sum + x.count, 0) > e.count)

  if (!shownItem) {
    return (
      <Empty className="border">
        <EmptyHeader>
          <EmptyMedia variant="icon">
            <Icon icon={RankingIcon} />
          </EmptyMedia>
          <EmptyTitle>No leaderboards yet</EmptyTitle>
          <EmptyDescription>Each tracker that&apos;s on gets a leaderboard here.</EmptyDescription>
        </EmptyHeader>
      </Empty>
    )
  }

  const step = (by: 1 | -1) => {
    const from = date ?? (shown.period === period ? latest?.bucket : undefined)
    if (!from) return
    const next = shiftBucket(period, from, by)
    const afterNext = next && shiftBucket(period, next, 1)
    const today = new Date().toISOString().slice(0, 10)
    // Stepping into the current period: follow "now" again.
    setDate(by === 1 && afterNext && afterNext > today ? undefined : next)
  }

  return (
    <div className="flex flex-col gap-4">
      {trackers.length + matchups.length > 1 && (
        <TrackerTabs
          trackers={[...trackers, ...matchups]}
          value={(matchup ?? tracker)!.key}
          onChange={(key) => setParams({ tracker: key })}
        />
      )}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <Tabs value={period} onValueChange={(v) => setParams({ period: v as Period })}>
          <TabsList aria-label="Period">
            {PERIODS.map((p) => (
              <TabsTrigger key={p.value} value={p.value}>
                {p.label}
              </TabsTrigger>
            ))}
          </TabsList>
        </Tabs>
        {tracker && (tracker.showTopReactors || tracker.showTopSounds) && (
          <Tabs value={view} onValueChange={(v) => setParams({ view: v as View })}>
            <TabsList aria-label="Ranking">
              <TabsTrigger value="top">{tracker.showTopSounds ? "Top players" : "Top"}</TabsTrigger>
              {tracker.showTopReactors && <TabsTrigger value="reactors">Top reactors</TabsTrigger>}
              {tracker.showTopSounds && <TabsTrigger value="sounds">Top sounds</TabsTrigger>}
            </TabsList>
          </Tabs>
        )}
      </div>

      {matchupFailed ? (
        <Card>
          <CardContent>{BOARD_FAILED}</CardContent>
        </Card>
      ) : (
        <Card aria-busy={updating}>
          <CardHeader className="grid-cols-1">
            <CardTitle className="flex items-center gap-2 wrap-anywhere">
              <EmojiGlyph
                display={shownItem.emojiDisplay}
                imageUrl={shownItem.emojiImageUrl}
                className="size-5 shrink-0"
              />
              {shownItem.name}
            </CardTitle>
            <CardDescription className="col-span-full flex flex-col gap-1 wrap-anywhere">
              {shownItem.description && <span className="text-foreground">{shownItem.description}</span>}
              {shown.matchup && <MatchupWorth matchup={matchupBoard?.matchup ?? shown.matchup} />}
              {shown.view === "reactors" && <span>Who reacted the most.</span>}
              {shown.view === "sounds" && <span>The sounds played the most, and who played each one.</span>}
              {breakdown && (
                <span className="flex flex-wrap items-center gap-1.5">
                  Counts
                  {emojis.map((e) => (
                    <EmojiGlyph key={e.emoji} display={e.emojiDisplay} imageUrl={e.emojiImageUrl} className="size-4" />
                  ))}
                </span>
              )}
              <span className="flex items-center gap-1.5">
                <span role="status">{latest ? latest.label : "Loading…"}</span>
                <UpdatingSpinner updating={updating} />
              </span>
              {emojiTotals && <EmojiBreakdown emojis={emojis} counts={emojiTotals} />}
            </CardDescription>
            {latest && (
              <CardAction className={cn("flex gap-1", shown.period === "all" && "invisible")}>
                <Button variant="outline" size="icon" aria-label="Previous period" onClick={() => step(-1)}>
                  <Icon icon={ArrowLeft01Icon} />
                </Button>
                <Button
                  variant="outline"
                  size="icon"
                  aria-label="Next period"
                  disabled={date === undefined}
                  onClick={() => step(1)}
                >
                  <Icon icon={ArrowRight01Icon} />
                </Button>
              </CardAction>
            )}
          </CardHeader>
          <CardContent data-updating={updating || undefined} className={UPDATING_TEXT}>
            {matchupBoard ? (
              <ErrorBoundary
                key={`${matchupBoard.matchup.key} ${matchupBoard.period} ${matchupBoard.bucket}`}
                context="Showing a matchup's board failed"
                fallback={BOARD_FAILED}
              >
                <MatchupBoard board={matchupBoard} />
              </ErrorBoundary>
            ) : !board ? (
              <div className="flex flex-col gap-2">
                <Skeleton className="h-10" />
                <Skeleton className="h-10" />
                <Skeleton className="h-10" />
              </div>
            ) : shown.view === "sounds" ? (
              <TopSounds sounds={board.sounds ?? []} />
            ) : board.entries.length === 0 ? (
              <p className="py-6 text-center text-sm text-muted-foreground">Nobody yet in this period.</p>
            ) : (
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead className="w-12">#</TableHead>
                    <TableHead>Member</TableHead>
                    <TableHead className="text-end">
                      {breakdown || board.tracker.kind === "soundboard"
                        ? "Total"
                        : shown.view === "reactors"
                          ? "Reactions"
                          : "Count"}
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
                                <span className="hidden truncate text-muted-foreground sm:inline">
                                  @{entry.username}
                                </span>
                              )}
                            </div>
                            {breakdown && entry.emojis && <EmojiBreakdown emojis={emojis} counts={entry.emojis} />}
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
            {board?.catchingUp && (
              <p className="mt-3 text-xs text-pretty text-muted-foreground">
                Still counting reactions from before this was turned on, so these may be low for now.
              </p>
            )}
            {overlaps && (
              <p className="mt-3 text-xs text-muted-foreground">
                {(board?.tracker.kind ?? shown.tracker?.kind) === "emojiUse"
                  ? "A message using more than one of these counts once in the total."
                  : "Someone reacting with more than one of these on a message counts once in the total."}
              </p>
            )}
          </CardContent>
        </Card>
      )}
      {settingsHref && shown.tracker?.kind === "reaction" && !shown.tracker.showTopReactors && (
        <p className="max-w-prose text-sm text-pretty text-muted-foreground">
          {trackerLabel(shown.tracker)} doesn&apos;t show top reactors.{" "}
          <Link href={settingsHref(shown.tracker.key)} className={TEXT_LINK}>
            Turn them on in its settings
          </Link>
          .
        </p>
      )}
    </div>
  )
}

/** How many times each of a tracker's emoji was used, in the tracker's order. Unused ones are left out. */
export function EmojiBreakdown({
  emojis,
  counts,
}: {
  emojis: TrackerEmoji[]
  counts: { emoji: string; count: number }[]
}) {
  const byEmoji = new Map(counts.map((c) => [c.emoji, c.count]))
  const used = emojis.filter((e) => (byEmoji.get(e.emoji) ?? 0) > 0)
  if (used.length === 0) return null
  return (
    <ul className="flex flex-wrap gap-x-3 gap-y-0.5 text-xs text-muted-foreground" aria-label="By emoji">
      {used.map((e) => (
        <li key={e.emoji} className="flex items-center gap-1 tabular-nums">
          <EmojiGlyph display={e.emojiDisplay} imageUrl={e.emojiImageUrl} className="size-3.5" />
          {byEmoji.get(e.emoji)?.toLocaleString()}
        </li>
      ))}
    </ul>
  )
}

/**
 * The sounds someone played most, as each sound's emoji (or its name without
 * one) and count. Sounds from other servers come last, as one "Sounds from other servers".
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

/** The "Top sounds" table: each sound's plays, and the people who played it the most. */
function TopSounds({
  sounds,
}: {
  sounds: {
    rank: number
    id: string
    name: string
    emoji?: string
    count: number
    players: { userId: string; displayName: string; avatarUrl?: string; count: number }[]
  }[]
}) {
  if (sounds.length === 0) {
    return <p className="py-6 text-center text-sm text-muted-foreground">No sounds played yet in this period.</p>
  }
  return (
    <Table>
      <TableHeader>
        <TableRow>
          <TableHead className="w-12">#</TableHead>
          <TableHead>Sound</TableHead>
          <TableHead className="text-end">Plays</TableHead>
        </TableRow>
      </TableHeader>
      <TableBody>
        {sounds.map((sound) => (
          <TableRow key={sound.id}>
            <TableCell className="font-medium tabular-nums">
              {MEDALS[sound.rank - 1] ? <EmojiGlyph display={MEDALS[sound.rank - 1]} className="size-5" /> : sound.rank}
            </TableCell>
            <TableCell>
              <div className="flex min-w-0 flex-col gap-1">
                <span className="flex min-w-0 items-center gap-2">
                  {sound.emoji && <EmojiGlyph display={sound.emoji} className="size-4" />}
                  <span className="truncate">{sound.name}</span>
                </span>
                {sound.players.length > 0 && (
                  <ul
                    className="flex flex-wrap gap-x-3 gap-y-1 text-xs text-muted-foreground"
                    aria-label="Played most by"
                  >
                    {sound.players.map((p) => (
                      <li key={p.userId} className="flex items-center gap-1.5 tabular-nums">
                        <UserAvatar name={p.displayName} avatarUrl={p.avatarUrl} className="size-4" />
                        <span className="truncate">{p.displayName}</span>
                        {p.count}
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            </TableCell>
            <TableCell className="text-end font-medium tabular-nums">{sound.count}</TableCell>
          </TableRow>
        ))}
      </TableBody>
    </Table>
  )
}

/** One row of tabs, one per tracker and matchup, that scrolls sideways when they don't all fit. */
function TrackerTabs({
  trackers,
  value,
  onChange,
}: {
  trackers: Pick<Tracker, "key" | "name" | "emojiDisplay" | "emojiImageUrl">[]
  value: string
  onChange: (key: string) => void
}) {
  return (
    <Tabs value={value} onValueChange={(v) => onChange(v as string)} className="border-b">
      <LineTabsRow
        aria-label="Tracker"
        value={value}
        tabs={trackers.map((t) => ({
          value: t.key,
          label: (
            <>
              <EmojiGlyph display={t.emojiDisplay} imageUrl={t.emojiImageUrl} className="size-4" />
              {t.name}
            </>
          ),
        }))}
      />
    </Tabs>
  )
}
