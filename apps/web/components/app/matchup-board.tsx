"use client"

import { cn } from "cn"
import type { FunctionReturnType } from "convex/server"
import type { api } from "@repo/backend/convex/_generated/api"

import { EmojiGlyph } from "@/components/app/emoji"
import { UserAvatar } from "@/components/app/guild-avatar"

export type MatchupBoardData = FunctionReturnType<typeof api.leaderboards.matchup>
type Standings = Pick<MatchupBoardData, "matchup" | "first" | "second" | "even">
export type Matchup = MatchupBoardData["matchup"]
type SideKey = "first" | "second"
type Entry = MatchupBoardData["first"]["entries"][number]

const MEDALS = ["🥇", "🥈", "🥉"]
const SIDES = ["first", "second"] as const
const SIDE_COLOR: Record<SideKey, string> = { first: "bg-series-1", second: "bg-series-2" }

function SideIcon({ side, className }: { side: Matchup["first"]; className?: string }) {
  return <EmojiGlyph display={side.emojiDisplay} imageUrl={side.emojiImageUrl} className={className} />
}

/** "Each 🚩 counts as 3 🙌", when one side's points are worth more. */
export function MatchupWorth({ matchup }: { matchup: Pick<Matchup, "first" | "second" | "secondWeight"> }) {
  if (matchup.secondWeight === 1) return null
  return (
    <span>
      Each <SideIcon side={matchup.second} className="size-4 align-text-bottom" /> counts as {matchup.secondWeight}
      &nbsp;
      <SideIcon side={matchup.first} className="size-4 align-text-bottom" />
    </span>
  )
}

const evenText = (even: number) =>
  even === 1 ? "1 member is on neither side." : `${even.toLocaleString()} members are on neither side.`

function PointsBar({ board }: { board: Standings }) {
  if (board.first.points + board.second.points === 0) return <div className="h-2 bg-muted" />
  return (
    <div className="flex h-2 gap-0.5" aria-hidden>
      {SIDES.map((key) =>
        board[key].points > 0 ? (
          <div key={key} className={SIDE_COLOR[key]} style={{ flexGrow: board[key].points, flexBasis: 0 }} />
        ) : null
      )}
    </div>
  )
}

function PointsNote({ board }: { board: Standings }) {
  if (board.second.points === board.second.total) return null
  return (
    <p className="text-end text-xs text-muted-foreground tabular-nums">
      Counts as {board.second.points.toLocaleString()}
    </p>
  )
}

function Totals({ board }: { board: Standings }) {
  const { matchup } = board
  return (
    <div className="flex flex-col gap-3">
      <div className="flex items-end justify-between gap-3 @min-[15rem]:gap-6">
        {SIDES.map((key) => (
          <div
            key={key}
            className={cn(
              "flex min-w-0 flex-1 flex-col gap-2 @min-[15rem]:flex-initial",
              key === "second" && "items-end text-end"
            )}
          >
            <span
              className={cn(
                "flex max-w-full flex-col gap-1.5 text-sm @min-[15rem]:flex-row @min-[15rem]:items-center",
                key === "second" && "items-end"
              )}
            >
              <SideIcon side={matchup[key]} className="size-4" />
              <span className="max-w-full min-w-0 wrap-break-word @min-[15rem]:truncate">{matchup[key].name}</span>
            </span>
            <span className="text-2xl leading-none font-medium tabular-nums">{board[key].total.toLocaleString()}</span>
          </div>
        ))}
      </div>
      <PointsBar board={board} />
      <PointsNote board={board} />
    </div>
  )
}

function Counts({ matchup, entry }: { matchup: Matchup; entry: Entry }) {
  return (
    <span className="flex items-center gap-3 text-xs text-muted-foreground tabular-nums">
      {SIDES.map((key) => (
        <span key={key} className="flex items-center gap-1">
          <SideIcon side={matchup[key]} className="size-3.5" />
          <span className="sr-only">{matchup[key].name}</span>
          {entry[key].toLocaleString()}
        </span>
      ))}
    </span>
  )
}

/** A matchup's board, laid out for the space it's in: two lists, the same two mirrored on phones, or stacked. */
export function MatchupBoard({ board }: { board: Standings }) {
  return (
    <div className="@container">
      <div className="flex flex-col gap-8">
        <Totals board={board} />
        <SideBySide board={board} className="hidden @lg:grid" />
        <FaceToFace board={board} className="@lg:hidden" />
        {board.even > 0 && <p className="text-sm text-muted-foreground">{evenText(board.even)}</p>}
      </div>
    </div>
  )
}

function SideBySide({ board, className }: { board: Standings; className: string }) {
  const { matchup } = board
  return (
    <div className={cn("grid-cols-2 gap-x-10", className)}>
      {SIDES.map((key) => (
        <section key={key} className="flex min-w-0 flex-col gap-4">
          <div className="flex items-baseline justify-between gap-3">
            <h3 className="min-w-0 truncate text-sm font-medium">
              {matchup[key].name} side
              <span className="ms-2 font-normal text-muted-foreground tabular-nums">{board[key].members}</span>
            </h3>
            {board[key].entries.length > 0 && <span className="shrink-0 text-xs text-muted-foreground">Ahead by</span>}
          </div>
          {board[key].entries.length === 0 ? (
            <p className="text-sm text-muted-foreground">Nobody yet.</p>
          ) : (
            <ol className="flex flex-col gap-4">
              {board[key].entries.map((entry) => (
                <li key={entry.userId} className="flex items-center gap-3">
                  <span className="flex w-5 shrink-0 justify-center text-sm font-medium tabular-nums">
                    {MEDALS[entry.rank - 1] ? (
                      <EmojiGlyph display={MEDALS[entry.rank - 1]} className="size-5" />
                    ) : (
                      entry.rank
                    )}
                  </span>
                  <UserAvatar name={entry.displayName} avatarUrl={entry.avatarUrl} className="size-8" />
                  <span className="flex min-w-0 flex-1 flex-col gap-0.5">
                    <span className="truncate">{entry.displayName}</span>
                    <Counts matchup={matchup} entry={entry} />
                  </span>
                  <span className="font-medium tabular-nums">{entry.lead.toLocaleString()}</span>
                </li>
              ))}
            </ol>
          )}
        </section>
      ))}
    </div>
  )
}

/** Two short columns that mirror each other. Below 15rem (very large text on a small phone) they stack. */
function FaceToFace({ board, className }: { board: Standings; className: string }) {
  const { matchup } = board
  return (
    <div className={cn("grid gap-x-4 gap-y-10 @min-[15rem]:grid-cols-2", className)}>
      {SIDES.map((key) => {
        const mirrored = key === "second"
        return (
          <section
            key={key}
            className={cn("flex min-w-0 flex-col gap-5", mirrored && "@min-[15rem]:items-end @min-[15rem]:text-end")}
          >
            <h3 className="text-sm text-muted-foreground">
              <span className="block font-medium text-foreground @min-[15rem]:sr-only">{matchup[key].name} side</span>{" "}
              {board[key].entries.length > 0 ? "Ahead by" : "Nobody yet"}
            </h3>
            <ol className="flex w-full flex-col gap-6">
              {board[key].entries.map((entry) => (
                <li
                  key={entry.userId}
                  className={cn("flex min-w-0 flex-col gap-1.5", mirrored && "@min-[15rem]:items-end")}
                >
                  <span className={cn("flex items-center gap-2", mirrored && "@min-[15rem]:flex-row-reverse")}>
                    <UserAvatar name={entry.displayName} avatarUrl={entry.avatarUrl} className="size-8" />
                    <span className="text-xl leading-none font-medium tabular-nums">{entry.lead.toLocaleString()}</span>
                    {MEDALS[entry.rank - 1] && <EmojiGlyph display={MEDALS[entry.rank - 1]} className="size-5" />}
                  </span>
                  <span className="max-w-full truncate text-sm">{entry.displayName}</span>
                  <Counts matchup={matchup} entry={entry} />
                </li>
              ))}
            </ol>
          </section>
        )
      })}
    </div>
  )
}
