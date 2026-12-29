"use client"

import * as React from "react"
import Link from "next/link"
import { Collapsible } from "@base-ui/react/collapsible"
import { useMutation, useQuery } from "convex/react"
import type { FunctionArgs, FunctionReturnType } from "convex/server"
import { api } from "@repo/backend/convex/_generated/api"
import { ArrowDown01Icon, LinkSquare02Icon } from "@hugeicons/core-free-icons"

import { TEXT_LINK } from "@/components/app/links"
import { NewIssueDialog, type IssueDraft } from "@/components/app/new-issue-dialog"
import { DisabledReason, useStaffRole } from "@/components/app/staff-role"
import { Button } from "@/components/ui/button"
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card"
import { Icon } from "@/components/ui/icon"
import { Skeleton } from "@/components/ui/skeleton"
import { toast } from "@/components/ui/toast"
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip"
import { errorMessage } from "@/lib/errors"
import { fullTime, shortDay, timeAgo } from "@/lib/time"
import { cn } from "@/lib/utils"

type Queue = FunctionReturnType<typeof api.staff.notUsefulQueue>
type Item = Queue["items"][number]
type Theme = Queue["themes"][number]
type Outcome = FunctionArgs<typeof api.staff.reviewKept>["outcome"]

/** The ways to close answers without filing an issue. Both delete their text. */
const OUTCOMES: { outcome: Outcome; label: string; done: string }[] = [
  { outcome: "savedReply", label: "Needs saved reply", done: "Marked as needing a saved reply" },
  { outcome: "ignore", label: "Ignore", done: "Ignored" },
]

/** The issue being written. `key` is what it's about, so each keeps its own form; `item` is set for a single answer. */
type Filing = { key: string; draft: IssueDraft; item?: Item }

const allOf = (count: number) => (count === 2 ? "both" : `all ${count}`)

const versionOf = (item: Item) => `${item.model}${item.effort ? `, ${item.effort} effort` : ""}`

const fromTheme = (theme: Theme): Filing => ({
  key: theme.id,
  draft: {
    title: theme.title,
    description: `${theme.problem}\n\n**Suggested fix**\n\n${theme.fix}`,
    kind: "improvement",
    closes: theme.items.map((item) => item.id),
  },
})

const fromItem = (item: Item): Filing => ({
  key: item.id,
  draft: {
    title: "",
    description: `Answer version: ${item.prompt} (${versionOf(item)})\n\n`,
    kind: "improvement",
    closes: [item.id],
  },
  item,
})

/**
 * The AI answers members marked Not useful, kept for review. The weekly
 * review's themes come first, each with a suggested fix and its answers, then
 * the answers on their own. Filing a prompt fix, or closing them another way,
 * deletes the text and counts how it ended.
 */
export function NotUsefulQueue() {
  const queue = useQuery(api.staff.notUsefulQueue)
  const [filing, setFiling] = React.useState<Filing | null>(null)
  const [open, setOpen] = React.useState(false)
  if (!queue) return <Skeleton className="h-48" />

  const file = (next: Filing) => {
    setFiling(next)
    setOpen(true)
  }
  const { themes, items, outcomes } = queue
  const reviewed = outcomes.fixPrompt + outcomes.savedReply + outcomes.ignore
  return (
    <Card>
      <CardHeader>
        <CardTitle>AI answers to review</CardTitle>
        <CardDescription className="text-pretty">
          AI answers members marked 👎 in servers with rating on. Every Monday, Claude groups the ones that went wrong in
          the same way, and Otto DMs its owner if any are waiting. Otto keeps the question (names and mentions removed)
          and the answer for {queue.keptDays} days, or until you review it. What members are told is in the{" "}
          <Link href="/privacy#ai" className={TEXT_LINK}>
            Privacy Policy
          </Link>
          .
        </CardDescription>
      </CardHeader>
      <CardContent className="flex flex-col gap-8">
        {themes.length === 0 && items.length === 0 && (
          <p className="text-sm text-muted-foreground text-pretty">
            Nothing to review. When a member marks an AI answer Not useful, it shows up here.
          </p>
        )}
        {themes.length > 0 && (
          <section className="flex flex-col gap-4">
            <h3 className="font-heading text-base font-medium">Answers with the same problem</h3>
            <ul className="flex flex-col divide-y">
              {themes.map((theme) => (
                <ThemeRow key={theme.id} theme={theme} canFile={queue.canFile} onFile={file} />
              ))}
            </ul>
          </section>
        )}
        {items.length > 0 && (
          <section className="flex flex-col gap-4">
            {themes.length > 0 && <h3 className="font-heading text-base font-medium">Other answers</h3>}
            <ul className="flex flex-col divide-y">
              {items.map((item) => (
                <QueueItem key={item.id} item={item} canFile={queue.canFile} onFile={file} />
              ))}
            </ul>
          </section>
        )}
        {queue.more && (
          <p className="text-xs text-muted-foreground">More are waiting. They show up as you review these.</p>
        )}
        <p className="text-xs text-muted-foreground text-pretty">
          File a prompt fix opens a new Linear issue for you to edit, without the question or answer in it. Needs saved
          reply means a saved reply should answer this. All three delete Otto&apos;s copy of the text and keep only a
          count.
          {reviewed + outcomes.expired > 0 &&
            ` Last 30 days: ${outcomes.fixPrompt} to fix, ${outcomes.savedReply} for saved replies, ${outcomes.ignore} ignored, ${outcomes.expired} deleted unreviewed.`}
        </p>
      </CardContent>
      {filing && (
        <NewIssueDialog key={filing.key} open={open} onOpenChange={setOpen} draft={filing.draft}>
          {filing.item && <Passages item={filing.item} />}
        </NewIssueDialog>
      )}
    </Card>
  )
}

/** What several answers have in common, what would fix them, and the answers themselves on request. */
function ThemeRow({ theme, canFile, onFile }: { theme: Theme; canFile: boolean; onFile: (filing: Filing) => void }) {
  const [open, setOpen] = React.useState(false)
  const count = theme.items.length
  return (
    <Collapsible.Root
      open={open}
      onOpenChange={setOpen}
      render={<li className="flex flex-col gap-3 py-4 first:pt-0 last:pb-0" />}
    >
      <div className="flex flex-col gap-1">
        <h4 className="text-sm font-medium text-pretty">{theme.title}</h4>
        <p className="text-sm text-pretty text-muted-foreground">{theme.problem}</p>
      </div>
      <Passage label="Suggested fix">{theme.fix}</Passage>
      <ReviewActions
        ids={theme.items.map((item) => item.id)}
        canFile={canFile}
        onFile={() => onFile(fromTheme(theme))}
      >
        <span className="ms-auto text-xs text-muted-foreground">Applies to {allOf(count)} answers</span>
      </ReviewActions>
      <Collapsible.Trigger
        render={
          <Button variant="ghost" size="sm" className="self-start">
            {open ? "Hide" : "Show"} the {count} answers
            <Icon
              icon={ArrowDown01Icon}
              data-icon="inline-end"
              className={cn("transition-transform duration-200 motion-reduce:transition-none", open && "rotate-180")}
            />
          </Button>
        }
      />
      <Collapsible.Panel className="h-(--collapsible-panel-height) overflow-clip transition-[height] duration-200 ease-out [overflow-clip-margin:4px] data-ending-style:h-0 data-starting-style:h-0 motion-reduce:transition-none">
        <ul className="flex flex-col divide-y border px-4">
          {theme.items.map((item) => (
            <QueueItem key={item.id} item={item} canFile={canFile} onFile={onFile} className="first:pt-4 last:pb-4" />
          ))}
        </ul>
      </Collapsible.Panel>
    </Collapsible.Root>
  )
}

function QueueItem({
  item,
  canFile,
  onFile,
  className,
}: {
  item: Item
  canFile: boolean
  onFile: (filing: Filing) => void
  className?: string
}) {
  return (
    <li className={cn("flex flex-col gap-3 py-4 first:pt-0 last:pb-0", className)}>
      <div className="flex flex-col gap-0.5 text-xs text-muted-foreground">
        <span>
          <span className="font-medium text-foreground">{item.guildName}</span> (kept {shortDay(item.keptAt)})
        </span>
        <span>
          Version <span className="font-mono">{item.prompt}</span> ({versionOf(item)})
        </span>
      </div>
      <Passages item={item} />
      <ReviewActions ids={[item.id]} canFile={canFile} onFile={() => onFile(fromItem(item))}>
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
      </ReviewActions>
    </li>
  )
}

/** The three ways to close one answer, or all of a theme's. `children` go at the end of the row. */
function ReviewActions({
  ids,
  canFile,
  onFile,
  children,
}: {
  ids: Item["id"][]
  canFile: boolean
  onFile: () => void
  children?: React.ReactNode
}) {
  const review = useMutation(api.staff.reviewKept)
  const { canChange } = useStaffRole()
  const [busy, setBusy] = React.useState(false)

  async function close({ outcome, done }: (typeof OUTCOMES)[number]) {
    setBusy(true)
    try {
      await review({ ids, outcome })
      toast.add({
        title: done,
        description: ids.length === 1 ? "The text is deleted." : `The text of ${allOf(ids.length)} answers is deleted.`,
        type: "success",
      })
    } catch (error) {
      toast.add({ title: "Couldn't save", description: errorMessage(error), type: "error" })
      setBusy(false)
    }
  }

  return (
    <div className="flex flex-wrap items-center gap-2">
      <DisabledReason reason={canChange ? null : "Viewers can't review answers."} className="max-sm:w-full">
        <div className="grid w-full grid-cols-2 gap-2 sm:flex sm:w-auto">
          <DisabledReason
            reason={canChange && !canFile ? "Linear isn't set up on this bot." : null}
            className="max-sm:order-last max-sm:col-span-2"
          >
            <Button
              variant="outline"
              size="sm"
              className="max-sm:order-last max-sm:col-span-2 max-sm:h-9 max-sm:w-full"
              disabled={busy || !canChange || !canFile}
              onClick={onFile}
            >
              File a prompt fix
            </Button>
          </DisabledReason>
          {OUTCOMES.map((outcome) => (
            <Button
              key={outcome.outcome}
              variant="outline"
              size="sm"
              className="max-sm:h-9"
              disabled={busy || !canChange}
              onClick={() => void close(outcome)}
            >
              {outcome.label}
            </Button>
          ))}
        </div>
      </DisabledReason>
      {children}
    </div>
  )
}

function Passages({ item }: { item: Item }) {
  return (
    <div className="flex flex-col gap-3">
      <Passage label="Question">
        {item.question || <span className="text-muted-foreground">Otto couldn&apos;t read the question.</span>}
      </Passage>
      <Passage label="Answer">{item.answer}</Passage>
    </div>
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
