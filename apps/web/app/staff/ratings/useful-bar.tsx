"use client"

import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip"

export const number = new Intl.NumberFormat()

/** Share of votes that said useful, 0 to 100, or null with no votes. */
export function usefulShare(tally: { up: number; down: number }) {
  const votes = tally.up + tally.down
  return votes === 0 ? null : Math.round((tally.up / votes) * 100)
}

/** Useful against not useful as one thin split bar, with the share above it. */
export function UsefulBar({ tally }: { tally: { up: number; down: number } }) {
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

