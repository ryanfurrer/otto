"use client"

import * as React from "react"
import Link from "next/link"
import { useAction, useMutation, useQuery } from "convex/react"
import { api } from "@repo/backend/convex/_generated/api"
import type { FunctionReturnType } from "convex/server"
import { describeSchedule, hourLabel, WEEKDAYS, type Frequency } from "@repo/backend/convex/lib/schedule"
import { Icon } from "@/components/ui/icon"
import {
  Add01Icon,
  AiMagicIcon,
  Alert02Icon,
  Delete02Icon,
  PencilEdit01Icon,
  PlayIcon,
} from "@hugeicons/core-free-icons"

import { useGuild } from "@/components/app/guild-context"
import { atLimit, ListLimitFooter } from "@/components/app/list-limit"
import { ChannelSelect, PostChannelsPicker } from "@/components/app/pickers"
import { RowActions } from "@/components/app/row-actions"
import { Alert, AlertAction, AlertDescription, AlertTitle } from "@/components/ui/alert"
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog"
import { Badge } from "@/components/ui/badge"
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
import { Empty, EmptyContent, EmptyDescription, EmptyHeader, EmptyMedia, EmptyTitle } from "@/components/ui/empty"
import { Field, FieldDescription, FieldGroup, FieldLabel } from "@/components/ui/field"
import { Input } from "@/components/ui/input"
import { Item, ItemContent, ItemDescription, ItemGroup, ItemMedia, ItemTitle } from "@/components/ui/item"
import { Select, SelectContent, SelectGroup, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"
import { Skeleton } from "@/components/ui/skeleton"
import { Spinner } from "@/components/ui/spinner"
import { Switch } from "@/components/ui/switch"
import { toast } from "@/components/ui/toast"
import { SegmentedControl } from "@/components/ui/segmented-control"
import { track } from "@/lib/analytics"
import { errorMessage } from "@/lib/errors"
import { timeAgo } from "@/lib/time"
import { useNewFromUrl } from "@/lib/open-from-url"
import { useControlledOpen } from "@/lib/use-controlled-open"

type Schedule = FunctionReturnType<typeof api.autoSummaries.list>["schedules"][number]

export default function SummariesPage() {
  const { guildId } = useGuild()
  const data = useQuery(api.autoSummaries.list, { guildId })
  const limits = useQuery(api.guilds.listLimits, { guildId })
  const full = !!data && atLimit(data.schedules.length, limits?.summaries)
  const [newOpen, setNewOpen] = useNewFromUrl()
  // Asked for a new one (from the command palette) while the button is off: don't open it later by surprise.
  if (newOpen && data && (!data.summariesOn || full)) setNewOpen(false)

  const newButton = (label: string, fromUrl = false) => (
    <ScheduleDialog
      {...(fromUrl ? { open: newOpen && !!data, onOpenChange: setNewOpen } : {})}
      trigger={
        <Button disabled={!data?.summariesOn || full}>
          <Icon icon={Add01Icon} data-icon="inline-start" />
          {label}
        </Button>
      }
    />
  )

  return (
    <div className="flex max-w-3xl flex-col gap-6">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <p className="max-w-prose text-sm text-muted-foreground">
          Post an AI summary of a channel every day or week. Each one covers everything since the last, and quiet
          stretches roll into the next one instead of posting.
          {data && <> Times are in the server&apos;s timezone ({data.timezone}).</>}
        </p>
        {newButton("New summary", true)}
      </div>

      {data && !data.summariesOn && (
        <Alert variant="warning">
          <Icon icon={Alert02Icon} />
          <AlertTitle>AI summaries are off</AlertTitle>
          <AlertDescription>
            Turn them on in Settings to schedule summaries.
            {data.schedules.length > 0 && " Until then, the ones below won't post."}
          </AlertDescription>
          <AlertAction>
            <Button size="sm" variant="outline" render={<Link href={`/g/${guildId}/settings`} />}>
              Open Settings
            </Button>
          </AlertAction>
        </Alert>
      )}

      {data === undefined ? (
        <>
          <Skeleton className="h-20" />
          <Skeleton className="h-20" />
        </>
      ) : data.schedules.length === 0 ? (
        <Empty className="border">
          <EmptyHeader>
            <EmptyMedia variant="icon">
              <Icon icon={AiMagicIcon} />
            </EmptyMedia>
            <EmptyTitle>No scheduled summaries</EmptyTitle>
            <EmptyDescription>
              For example, a daily recap of #general at 9 PM, so people can catch up in the morning.
            </EmptyDescription>
          </EmptyHeader>
          {data.summariesOn && <EmptyContent>{newButton("New summary")}</EmptyContent>}
        </Empty>
      ) : (
        <>
          <ItemGroup>
            {data.schedules.map((schedule) => (
              <ScheduleItem key={schedule._id} schedule={schedule} />
            ))}
          </ItemGroup>
          <ListLimitFooter count={data.schedules.length} max={limits?.summaries} things="scheduled summaries">
            These don&apos;t count toward the server&apos;s
            {limits?.summariesPerDay != null && ` ${limits.summariesPerDay}`} daily summaries.
          </ListLimitFooter>
        </>
      )}
    </div>
  )
}

function LastRun({ run }: { run: NonNullable<Schedule["lastRun"]> }) {
  if (run.status === "failed") {
    return (
      <p className="flex items-start gap-1.5 text-sm text-warning">
        <Icon icon={Alert02Icon} className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
        <span>
          Failed {timeAgo(run.at)}: {run.error}
        </span>
      </p>
    )
  }
  const messages = `${run.messageCount} ${run.messageCount === 1 ? "message" : "messages"}`
  return (
    <p className="text-sm text-muted-foreground">
      {run.status === "posted"
        ? `Last posted ${timeAgo(run.at)} (${messages})`
        : `Skipped ${timeAgo(run.at)} (only ${messages} so far, which roll into the next one)`}
    </p>
  )
}

function ScheduleItem({ schedule }: { schedule: Schedule }) {
  const { guildId, channelName } = useGuild()
  const setEnabled = useMutation(api.autoSummaries.setEnabled)
  const runNow = useMutation(api.autoSummaries.runNow)
  const posts = schedule.postChannelIds.length
    ? schedule.postChannelIds.map(channelName).join(", ")
    : "the same channel"

  const toggle = async (enabled: boolean) => {
    try {
      await setEnabled({ guildId, scheduleId: schedule._id, enabled })
      track("summary_toggled", { on: enabled })
    } catch (error) {
      toast.add({ title: "Couldn't update", description: errorMessage(error), type: "error" })
    }
  }
  const [editing, setEditing] = React.useState(false)
  const [removing, setRemoving] = React.useState(false)
  const run = async () => {
    try {
      await runNow({ guildId, scheduleId: schedule._id })
      track("summary_run_started")
      toast.add({ title: "Summarizing now", description: `It'll post in ${posts} in a moment.`, type: "success" })
    } catch (error) {
      toast.add({ title: "Couldn't run it", description: errorMessage(error), type: "error" })
    }
  }

  return (
    <Item variant="outline">
      <ItemMedia variant="icon">
        <Icon icon={AiMagicIcon} />
      </ItemMedia>
      <ItemContent>
        <ItemTitle>
          {channelName(schedule.channelId)}
          <Badge variant="outline">{schedule.frequency === "weekly" ? "Weekly" : "Daily"}</Badge>
          {!schedule.enabled && <Badge variant="outline">Off</Badge>}
          {schedule.running && (
            <Badge variant="secondary">
              <Spinner data-icon="inline-start" />
              Summarizing
            </Badge>
          )}
        </ItemTitle>
        <ItemDescription>
          {describeSchedule(schedule)}, posts in {posts}.
          {schedule.enabled && schedule.nextRunAt && <> Next one {timeAgo(schedule.nextRunAt)}.</>}
        </ItemDescription>
        {schedule.lastRun && <LastRun run={schedule.lastRun} />}
      </ItemContent>
      <RowActions
        actions={[
          { label: "Post one now", icon: PlayIcon, onSelect: () => void run(), disabled: schedule.running },
          { label: "Edit", icon: PencilEdit01Icon, onSelect: () => setEditing(true) },
          { label: "Remove", icon: Delete02Icon, onSelect: () => setRemoving(true), destructive: true },
        ]}
      >
        <Switch
          checked={schedule.enabled}
          onCheckedChange={(enabled) => void toggle(enabled)}
          aria-label={`${channelName(schedule.channelId)} summary`}
          className="ms-2"
        />
      </RowActions>
      <ScheduleDialog schedule={schedule} open={editing} onOpenChange={setEditing} />
      <RemoveSchedule schedule={schedule} open={removing} onOpenChange={setRemoving} />
    </Item>
  )
}

const FREQUENCY_ITEMS: { label: string; value: Frequency }[] = [
  { label: "Every day", value: "daily" },
  { label: "Every week", value: "weekly" },
]
const HOUR_ITEMS = Array.from({ length: 24 }, (_, hour) => ({ label: hourLabel(hour), value: hour }))
const DAY_ITEMS = WEEKDAYS.map((label, value) => ({ label, value }))

function NumberSelect({
  id,
  items,
  value,
  onChange,
}: {
  id: string
  items: { label: string; value: number }[]
  value: number
  onChange: (value: number) => void
}) {
  return (
    <Select items={items} value={value} onValueChange={(v) => onChange(v as number)}>
      <SelectTrigger id={id} className="w-full">
        <SelectValue />
      </SelectTrigger>
      <SelectContent>
        <SelectGroup>
          {items.map((item) => (
            <SelectItem key={item.value} value={item.value}>
              {item.label}
            </SelectItem>
          ))}
        </SelectGroup>
      </SelectContent>
    </Select>
  )
}

function ScheduleDialog({
  schedule,
  trigger,
  ...control
}: {
  schedule?: Schedule
  trigger?: React.ReactElement
  open?: boolean
  onOpenChange?: (open: boolean) => void
}) {
  const { guildId } = useGuild()
  const limits = useQuery(api.guilds.listLimits, { guildId })
  const save = useAction(api.autoSummaries.save)
  const [open, setOpen] = useControlledOpen(control)
  const [pending, setPending] = React.useState(false)
  const blank = {
    channelId: null as string | null,
    postChannelIds: [] as string[],
    frequency: "daily" as Frequency,
    hour: 21,
    weekday: 1,
    minMessages: "10",
  }
  const [form, setForm] = React.useState(blank)

  // Fill the form each time the dialog opens, however it was opened.
  const [filledFor, setFilledFor] = React.useState(false)
  if (open !== filledFor) {
    setFilledFor(open)
    if (open) {
      setForm(
        schedule
          ? {
              channelId: schedule.channelId,
              postChannelIds: schedule.postChannelIds,
              frequency: schedule.frequency,
              hour: schedule.hour,
              weekday: schedule.weekday ?? 1,
              minMessages: String(schedule.minMessages),
            }
          : blank
      )
    }
  }

  const minMessages = Number(form.minMessages)
  const validMin = Number.isInteger(minMessages) && minMessages >= 1 && minMessages <= 500

  const submit = async (event: React.FormEvent) => {
    event.preventDefault()
    if (!form.channelId || !validMin) return
    setPending(true)
    try {
      await save({
        guildId,
        scheduleId: schedule?._id,
        channelId: form.channelId,
        postChannelIds: form.postChannelIds,
        frequency: form.frequency,
        hour: form.hour,
        weekday: form.frequency === "weekly" ? form.weekday : undefined,
        minMessages,
      })
      track(schedule ? "summary_edited" : "summary_created", {
        frequency: form.frequency,
        post_channels: form.postChannelIds.length,
      })
      toast.add({ title: schedule ? "Saved" : "Summary added", type: "success" })
      setOpen(false)
    } catch (error) {
      toast.add({ title: "Couldn't save", description: errorMessage(error), type: "error" })
    } finally {
      setPending(false)
    }
  }

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      {trigger && <DialogTrigger render={trigger} />}
      <DialogContent>
        <form onSubmit={submit} className="flex flex-col gap-6">
          <DialogHeader>
            <DialogTitle>{schedule ? "Edit scheduled summary" : "New summary"}</DialogTitle>
            <DialogDescription>
              Otto reads the channel&apos;s new messages, has Claude summarize them, and posts the summary.
            </DialogDescription>
          </DialogHeader>
          <FieldGroup>
            <Field>
              <FieldLabel htmlFor="schedule-channel">Summarize</FieldLabel>
              <ChannelSelect
                id="schedule-channel"
                value={form.channelId}
                onChange={(channelId) => setForm({ ...form, channelId })}
              />
            </Field>
            <Field>
              <FieldLabel>How often</FieldLabel>
              <SegmentedControl
                aria-label="How often"
                value={form.frequency}
                onValueChange={(frequency) => setForm({ ...form, frequency })}
                options={FREQUENCY_ITEMS}
              />
            </Field>
            <div className="grid gap-4 sm:grid-cols-2">
              {form.frequency === "weekly" && (
                <Field>
                  <FieldLabel htmlFor="schedule-day">Day</FieldLabel>
                  <NumberSelect
                    id="schedule-day"
                    items={DAY_ITEMS}
                    value={form.weekday}
                    onChange={(weekday) => setForm({ ...form, weekday })}
                  />
                </Field>
              )}
              <Field>
                <FieldLabel htmlFor="schedule-hour">Time</FieldLabel>
                <NumberSelect
                  id="schedule-hour"
                  items={HOUR_ITEMS}
                  value={form.hour}
                  onChange={(hour) => setForm({ ...form, hour })}
                />
              </Field>
            </div>
            <Field>
              <FieldLabel htmlFor="schedule-posts">
                Post in <span className="font-normal text-muted-foreground">(optional)</span>
              </FieldLabel>
              <PostChannelsPicker
                id="schedule-posts"
                value={form.postChannelIds}
                onChange={(postChannelIds) => setForm({ ...form, postChannelIds })}
                placeholder="The summarized channel"
              />
              <FieldDescription>
                {limits?.postChannels != null &&
                  `Up to ${limits.postChannels} ${limits.postChannels === 1 ? "channel" : "channels"}. `}
                Leave it empty to post in the channel being summarized. Otto needs Send Messages and Embed Links
                wherever it posts.
              </FieldDescription>
            </Field>
            <Field>
              <FieldLabel htmlFor="schedule-min">Skip when there are fewer than</FieldLabel>
              <div className="flex items-center gap-2">
                <Input
                  id="schedule-min"
                  type="number"
                  min={1}
                  max={500}
                  className="w-24"
                  value={form.minMessages}
                  onChange={(e) => setForm({ ...form, minMessages: e.target.value })}
                  aria-invalid={!validMin}
                />
                <span className="text-sm text-muted-foreground">new messages</span>
              </div>
              <FieldDescription>Skipped messages are included in the next summary.</FieldDescription>
            </Field>
          </FieldGroup>
          <DialogFooter>
            <Button type="submit" disabled={pending || !form.channelId || !validMin}>
              {pending && <Spinner data-icon="inline-start" />}
              {schedule ? "Save" : "Add summary"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}

function RemoveSchedule({
  schedule,
  open,
  onOpenChange,
}: {
  schedule: Schedule
  open: boolean
  onOpenChange: (open: boolean) => void
}) {
  const { guildId, channelName } = useGuild()
  const remove = useMutation(api.autoSummaries.remove)
  const name = `the ${schedule.frequency === "weekly" ? "weekly" : "daily"} summary of ${channelName(schedule.channelId)}`
  return (
    <AlertDialog open={open} onOpenChange={onOpenChange}>
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>Remove {name}?</AlertDialogTitle>
          <AlertDialogDescription>Summaries it already posted stay in Discord.</AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel>Cancel</AlertDialogCancel>
          <AlertDialogAction
            variant="destructive"
            onClick={async () => {
              try {
                await remove({ guildId, scheduleId: schedule._id })
                track("summary_deleted")
                toast.add({ title: `Removed ${name}`, type: "success" })
              } catch (error) {
                toast.add({ title: "Couldn't remove", description: errorMessage(error), type: "error" })
              }
            }}
          >
            Remove
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  )
}
