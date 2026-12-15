"use client"

import * as React from "react"
import { useMutation } from "convex/react"
import { api } from "@repo/backend/convex/_generated/api"
import type { FunctionReturnType } from "convex/server"
import { Icon } from "@/components/ui/icon"
import {
  AlertCircleIcon,
  CheckmarkCircle02Icon,
  InformationCircleIcon,
  TimeQuarterPassIcon,
} from "@hugeicons/core-free-icons"

import { useGuild } from "@/components/app/guild-context"
import { phraseList, reactionsText, trackerLabel } from "@/components/app/leaderboard-view"
import { ChannelSelect } from "@/components/app/pickers"
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert"
import { Button } from "@/components/ui/button"
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog"
import { Field, FieldDescription, FieldLabel } from "@/components/ui/field"
import { Spinner } from "@/components/ui/spinner"
import { toast } from "@/components/ui/toast"
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group"
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip"
import { errorMessage } from "@/lib/errors"

/** "Count past messages" (backfill): starting a job, following it, and saying when it's done. */

export type Tracker = FunctionReturnType<typeof api.trackers.list>[number]
export type Job = FunctionReturnType<typeof api.backfill.latest>[number]
export type Range = "30d" | "90d" | "1y" | "all"

export const RANGES: { value: Range; label: string }[] = [
  { value: "30d", label: "30 days" },
  { value: "90d", label: "90 days" },
  { value: "1y", label: "1 year" },
  { value: "all", label: "All time" },
]

const countFormat = new Intl.NumberFormat()

/** Progress of the tracker's latest "count past messages" job, if it's worth showing. */
export function JobStatus({ job }: { job: Job | undefined }) {
  const { guildId } = useGuild()
  const cancel = useMutation(api.backfill.cancel)
  const [openedAt] = React.useState(() => Date.now())
  if (!job) return null
  const found = `${countFormat.format(job.counted)} found in ${countFormat.format(job.scanned)} messages`

  if (job.status === "running") {
    return (
      <div className="flex flex-wrap items-center gap-2 pt-1 text-sm">
        <Spinner className="size-3.5" />
        <span>
          Counting past messages: {found}
          {job.currentChannel && (
            <span className="text-muted-foreground">
              {" "}
              (#{job.currentChannel}, channel {job.channelIndex + 1} of {job.channelCount})
            </span>
          )}
        </span>
        <Button
          variant="link"
          size="sm"
          className="h-auto p-0"
          onClick={() => cancel({ guildId, backfillId: job._id }).catch(() => {})}
        >
          Cancel
        </Button>
      </div>
    )
  }
  // Results stay up for a day, then the row goes back to normal.
  if (!job.finishedAt || openedAt - job.finishedAt > 24 * 60 * 60 * 1000) return null
  if (job.status === "failed") {
    return (
      <div className="flex flex-col gap-0.5 pt-1 text-sm">
        <p className="flex items-center gap-1.5 text-destructive">
          <Icon icon={AlertCircleIcon} className="size-3.5 shrink-0" />
          <span>Counting past messages failed: {job.error}</span>
        </p>
        {job.alertError && <p className="text-muted-foreground">{job.alertError}</p>}
      </div>
    )
  }
  return (
    <p className="flex items-center gap-1.5 pt-1 text-sm text-muted-foreground">
      {job.status === "done" && <Icon icon={CheckmarkCircle02Icon} className="size-3.5 shrink-0 text-success" />}
      <span>
        {job.status === "cancelled" ? "Stopped counting past messages" : "Counted past messages"} ({found})
        {job.skipped.length > 0 && <>. Skipped {channelList(job.skipped)} (no access)</>}
        {job.alertError && <>. {job.alertError}</>}
      </span>
    </p>
  )
}

/** "#a, #b, #c and 4 more" */
export function channelList(names: string[], max = 5) {
  const shown = names.slice(0, max).map((c) => `#${c}`).join(", ")
  return names.length > max ? `${shown} and ${names.length - max} more` : shown
}

export type Notify = { notify: "dm" | "channel" | "off"; channelId: string | null }
export const NOTIFY_DEFAULT: Notify = { notify: "dm", channelId: null }

export const notifyReady = (n: Notify) => n.notify !== "channel" || n.channelId !== null

function notifyArgs(n: Notify) {
  return { notify: n.notify, notifyChannelId: n.notify === "channel" ? (n.channelId ?? undefined) : undefined }
}

/** How to say a "count past messages" job is done. */
export function NotifyField({ value, onChange }: { value: Notify; onChange: (value: Notify) => void }) {
  return (
    <Field>
      <FieldLabel>When it&apos;s done</FieldLabel>
      <ToggleGroup
        variant="outline"
        value={[value.notify]}
        onValueChange={(next) => next[0] && onChange({ ...value, notify: next[0] as Notify["notify"] })}
        className="flex-wrap"
      >
        <ToggleGroupItem value="dm">DM me</ToggleGroupItem>
        <ToggleGroupItem value="channel">Post in a channel</ToggleGroupItem>
        <ToggleGroupItem value="off">Don&apos;t notify</ToggleGroupItem>
      </ToggleGroup>
      {value.notify === "channel" && (
        <ChannelSelect
          id="notify-channel"
          value={value.channelId}
          onChange={(channelId) => onChange({ ...value, channelId })}
        />
      )}
    </Field>
  )
}

export function BackfillDialog({
  tracker,
  running,
  variant = "icon",
}: {
  tracker: Tracker
  running: boolean
  /** An icon button for lists, or a labelled button. */
  variant?: "icon" | "button"
}) {
  const { guildId } = useGuild()
  const start = useMutation(api.backfill.start)
  const [open, setOpen] = React.useState(false)
  const [range, setRange] = React.useState<Range>("90d")
  const [notify, setNotify] = React.useState(NOTIFY_DEFAULT)
  const [pending, setPending] = React.useState(false)

  const submit = async () => {
    setPending(true)
    try {
      await start({ guildId, trackerId: tracker._id, range, ...notifyArgs(notify) })
      setOpen(false)
    } catch (error) {
      toast.add({ title: "Couldn't start", description: errorMessage(error), type: "error" })
    } finally {
      setPending(false)
    }
  }

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      {variant === "button" ? (
        <DialogTrigger
          render={<Button variant="outline" disabled={running || !tracker.enabled} />}
        >
          <Icon icon={TimeQuarterPassIcon} data-icon="inline-start" />
          Count past messages
        </DialogTrigger>
      ) : (
        <Tooltip>
          <TooltipTrigger
            render={
              <DialogTrigger
                render={
                  <Button
                    variant="ghost"
                    size="icon"
                    aria-label={`Count past messages for ${tracker.name}`}
                    disabled={running || !tracker.enabled}
                  />
                }
              />
            }
          >
            <Icon icon={TimeQuarterPassIcon} />
          </TooltipTrigger>
          <TooltipContent>Count past messages</TooltipContent>
        </Tooltip>
      )}
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Count past messages for {trackerLabel(tracker)}</DialogTitle>
          <DialogDescription>
            Otto reads the server&apos;s message history and counts{" "}
            {tracker.kind === "phrase" ? `every ${phraseList(tracker.phrases)}` : reactionsText(tracker)} it
            finds. Nothing is counted twice, so it&apos;s safe to run again.
          </DialogDescription>
        </DialogHeader>
        <Field>
          <FieldLabel>How far back</FieldLabel>
          <ToggleGroup
            variant="outline"
            value={[range]}
            onValueChange={(value) => value[0] && setRange(value[0] as Range)}
            className="flex-wrap"
          >
            {RANGES.map((r) => (
              <ToggleGroupItem key={r.value} value={r.value}>
                {r.label}
              </ToggleGroupItem>
            ))}
          </ToggleGroup>
          <FieldDescription>
            Every channel, thread, forum post and voice chat this tracker counts in, if Otto can read it. You can
            leave this page while it runs.
          </FieldDescription>
          {range === "all" && <AllTimeNotice />}
        </Field>
        <NotifyField value={notify} onChange={setNotify} />
        <DialogFooter>
          <Button onClick={submit} disabled={pending || !notifyReady(notify)}>
            {pending && <Spinner data-icon="inline-start" />}
            Start counting
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}

/** Shown when "All time" is picked: the whole history can be a lot of messages. */
export function AllTimeNotice() {
  return (
    <Alert variant="info">
      <Icon icon={InformationCircleIcon} />
      <AlertTitle>All time can take a while</AlertTitle>
      <AlertDescription>
        Otto reads every message the server has ever sent, about 100 at a time. A few thousand messages take a
        minute or two; years of history can take an hour or more. Progress shows on the tracker, and you can
        cancel any time.
      </AlertDescription>
    </Alert>
  )
}
