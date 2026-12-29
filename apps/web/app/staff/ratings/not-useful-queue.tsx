"use client"

import * as React from "react"
import Link from "next/link"
import { useMutation, useQuery } from "convex/react"
import type { FunctionReturnType } from "convex/server"
import { api } from "@repo/backend/convex/_generated/api"
import type { ReviewOutcome } from "@repo/backend/convex/lib/keptAnswers"
import { LinkSquare02Icon } from "@hugeicons/core-free-icons"

import { TEXT_LINK } from "@/components/app/links"
import { DisabledReason, useStaffRole } from "@/components/app/staff-role"
import { Button } from "@/components/ui/button"
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card"
import { Icon } from "@/components/ui/icon"
import { Skeleton } from "@/components/ui/skeleton"
import { toast } from "@/components/ui/toast"
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip"
import { errorMessage } from "@/lib/errors"
import { fullTime, shortDay, timeAgo } from "@/lib/time"

type Queue = FunctionReturnType<typeof api.staff.notUsefulQueue>
type Item = Queue["items"][number]

/** What each way of closing an answer means. All three delete its text. */
const OUTCOMES: { outcome: ReviewOutcome; label: string; help: string; done: string }[] = [
  { outcome: "fixPrompt", label: "Needs prompt fix", help: "the prompt needs work", done: "Marked as needing a prompt fix" },
  {
    outcome: "savedReply",
    label: "Needs saved reply",
    help: "a saved reply should answer this",
    done: "Marked as needing a saved reply",
  },
  { outcome: "ignore", label: "Ignore", help: "nothing to do", done: "Ignored" },
]

/**
 * The AI answers members marked Not useful, kept for review: the question
 * (names and mentions already taken out), Otto's answer and the version that
 * wrote it. Each way of closing one deletes its text and counts the outcome.
 */
export function NotUsefulQueue() {
  const queue = useQuery(api.staff.notUsefulQueue)
  if (!queue) return <Skeleton className="h-48" />

  const { outcomes } = queue
  const reviewed = outcomes.fixPrompt + outcomes.savedReply + outcomes.ignore
  return (
    <Card>
      <CardHeader>
        <CardTitle>AI answers to review</CardTitle>
        <CardDescription className="text-pretty">
          AI answers members marked 👎 in servers with rating on. Otto keeps the question (names and mentions removed) and
          the answer for {queue.keptDays} days, or until you review it. Choosing an outcome deletes the text at once. What
          members are told is in the{" "}
          <Link href="/privacy#ai" className={TEXT_LINK}>
            Privacy Policy
          </Link>
          .
        </CardDescription>
      </CardHeader>
      <CardContent className="flex flex-col gap-4">
        {queue.items.length === 0 ? (
          <p className="text-sm text-muted-foreground text-pretty">
            Nothing to review. When a member marks an AI answer Not useful, it shows up here.
          </p>
        ) : (
          <ul className="flex flex-col divide-y">
            {queue.items.map((item) => (
              <QueueItem key={item.id} item={item} />
            ))}
          </ul>
        )}
        {queue.more && (
          <p className="text-xs text-muted-foreground">More are waiting. They show up as you review these.</p>
        )}
        <p className="text-xs text-muted-foreground text-pretty">
          {OUTCOMES.map((o) => `${o.label}: ${o.help}`).join(", ")}. Only a count is kept.
          {reviewed + outcomes.expired > 0 &&
            ` Last 30 days: ${outcomes.fixPrompt} to fix, ${outcomes.savedReply} for saved replies, ${outcomes.ignore} ignored, ${outcomes.expired} deleted unreviewed.`}
        </p>
      </CardContent>
    </Card>
  )
}

function QueueItem({ item }: { item: Item }) {
  const review = useMutation(api.staff.reviewKept)
  const { canChange } = useStaffRole()
  const [busy, setBusy] = React.useState(false)

  async function close(outcome: (typeof OUTCOMES)[number]) {
    setBusy(true)
    try {
      await review({ id: item.id, outcome: outcome.outcome })
      toast.add({ title: outcome.done, description: "The text is deleted.", type: "success" })
    } catch (error) {
      toast.add({ title: "Couldn't save", description: errorMessage(error), type: "error" })
      setBusy(false)
    }
  }

  return (
    <li className="flex flex-col gap-3 py-4 first:pt-0 last:pb-0">
      <div className="flex flex-col gap-0.5 text-xs text-muted-foreground">
        <span>
          <span className="font-medium text-foreground">{item.guildName}</span> (kept {shortDay(item.keptAt)})
        </span>
        <span>
          Version <span className="font-mono">{item.prompt}</span> ({item.model}
          {item.effort ? `, ${item.effort} effort` : ""})
        </span>
      </div>
      <Passage label="Question">
        {item.question || <span className="text-muted-foreground">Otto couldn&apos;t read the question.</span>}
      </Passage>
      <Passage label="Answer">{item.answer}</Passage>
      <div className="flex flex-wrap items-center gap-2">
        <DisabledReason reason={canChange ? null : "Viewers can't review answers."} className="flex flex-wrap gap-2">
          {OUTCOMES.map((outcome) => (
            <Button
              key={outcome.outcome}
              variant="outline"
              size="sm"
              disabled={busy || !canChange}
              onClick={() => void close(outcome)}
            >
              {outcome.label}
            </Button>
          ))}
        </DisabledReason>
        {item.url && (
          <Tooltip>
            <TooltipTrigger
              render={
                <Button
                  variant="ghost"
                  size="icon-sm"
                  aria-label="Open this answer in Discord"
                  render={<a href={item.url} target="_blank" rel="noreferrer" />}
                />
              }
            >
              <Icon icon={LinkSquare02Icon} />
            </TooltipTrigger>
            <TooltipContent>Open this answer in Discord</TooltipContent>
          </Tooltip>
        )}
        <span className="ms-auto text-xs text-muted-foreground" title={fullTime.format(item.deleteAt)}>
          Deletes {timeAgo(item.deleteAt)}
        </span>
      </div>
    </li>
  )
}

function Passage({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="flex flex-col gap-1">
      <span className="text-xs font-medium text-muted-foreground">{label}</span>
      <p className="text-sm whitespace-pre-wrap break-words text-pretty">{children}</p>
    </div>
  )
}
