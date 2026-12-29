"use client"

import { useQuery } from "convex/react"
import { api } from "@repo/backend/convex/_generated/api"
import { channelNeedsText } from "@repo/backend/convex/lib/postProblems"
import { hourLabel, WEEKDAYS, type Frequency } from "@repo/backend/convex/lib/schedule"

import { useGuild } from "@/components/app/guild-context"
import { ChannelSelect, PostChannelsPicker } from "@/components/app/pickers"
import { Field, FieldDescription, FieldGroup, FieldLabel } from "@/components/ui/field"
import { Input } from "@/components/ui/input"
import { SegmentedControl } from "@/components/ui/segmented-control"
import { Select, SelectContent, SelectGroup, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"
import { cn } from "@/lib/utils"

/** A scheduled summary's form, as the New summary dialog and Ask Otto's draft fill it in. */
export type ScheduleForm = {
  channelId: string | null
  postChannelIds: string[]
  frequency: Frequency
  hour: number
  weekday: number
  /** Kept as typed, so the field can be cleared while editing. */
  minMessages: string
}

export const BLANK_SCHEDULE: ScheduleForm = {
  channelId: null,
  postChannelIds: [],
  frequency: "daily",
  hour: 21,
  weekday: 1,
  minMessages: "10",
}

export function validMinMessages(form: ScheduleForm) {
  const min = Number(form.minMessages)
  return Number.isInteger(min) && min >= 1 && min <= 500
}

const FREQUENCY_ITEMS: { label: string; value: Frequency }[] = [
  { label: "Every day", value: "daily" },
  { label: "Every week", value: "weekly" },
]
const HOUR_ITEMS = Array.from({ length: 24 }, (_, hour) => ({ label: hourLabel(hour), value: hour }))
const DAY_ITEMS = WEEKDAYS.map((label, value) => ({ label, value }))

/** What to summarize, how often, when, where it posts, and when to skip. */
export function ScheduleFields({ value, onChange }: { value: ScheduleForm; onChange: (value: ScheduleForm) => void }) {
  const { guildId } = useGuild()
  const limits = useQuery(api.guilds.listLimits, { guildId })
  const settings = useQuery(api.guilds.getSettings, { guildId })
  const validMin = validMinMessages(value)
  return (
    <FieldGroup>
      <Field>
        <FieldLabel htmlFor="schedule-channel">Summarize</FieldLabel>
        <ChannelSelect
          id="schedule-channel"
          value={value.channelId}
          onChange={(channelId) => onChange({ ...value, channelId })}
        />
      </Field>
      <Field>
        <FieldLabel>How often</FieldLabel>
        <SegmentedControl
          aria-label="How often"
          value={value.frequency}
          onValueChange={(frequency) => onChange({ ...value, frequency })}
          options={FREQUENCY_ITEMS}
        />
      </Field>
      <div className="grid gap-4 sm:grid-cols-2">
        {value.frequency === "weekly" && (
          <Field>
            <FieldLabel htmlFor="schedule-day">Day</FieldLabel>
            <NumberSelect
              id="schedule-day"
              items={DAY_ITEMS}
              value={value.weekday}
              onChange={(weekday) => onChange({ ...value, weekday })}
            />
          </Field>
        )}
        <Field>
          <FieldLabel htmlFor="schedule-hour">Time</FieldLabel>
          <NumberSelect
            id="schedule-hour"
            items={HOUR_ITEMS}
            value={value.hour}
            onChange={(hour) => onChange({ ...value, hour })}
          />
          {settings && <FieldDescription>Server timezone: {settings.timezone}</FieldDescription>}
        </Field>
      </div>
      <Field>
        <FieldLabel htmlFor="schedule-posts">
          Post in <span className="font-normal text-muted-foreground">(optional)</span>
        </FieldLabel>
        <PostChannelsPicker
          id="schedule-posts"
          value={value.postChannelIds}
          onChange={(postChannelIds) => onChange({ ...value, postChannelIds })}
          placeholder="The summarized channel"
        />
        <FieldDescription>
          {limits?.postChannels != null &&
            `Up to ${limits.postChannels} ${limits.postChannels === 1 ? "channel" : "channels"}. `}
          Leave it empty to post in the channel being summarized. {channelNeedsText("summaries")}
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
            value={value.minMessages}
            onChange={(e) => onChange({ ...value, minMessages: e.target.value })}
            aria-invalid={!validMin}
          />
          <span className="text-sm text-muted-foreground">new messages</span>
        </div>
        <FieldDescription className={cn(!validMin && "text-destructive")}>
          {validMin
            ? "When it's quieter than that, Otto doesn't post and counts those messages in the next one."
            : "Enter a whole number from 1 to 500."}
        </FieldDescription>
      </Field>
    </FieldGroup>
  )
}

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
