"use client"

import * as React from "react"
import { Icon } from "@/components/ui/icon"
import { Add01Icon, Cancel01Icon, ViewOffSlashIcon } from "@hugeicons/core-free-icons"
import {
  ANNOUNCE_PLACEHOLDERS,
  ANNOUNCE_TEMPLATE_MAX,
  ordinal,
  renderAnnouncement,
} from "@repo/backend/convex/lib/announce"
import { allowOttoText } from "@repo/backend/convex/lib/postProblems"
import { MAX_PHRASES } from "@repo/backend/convex/lib/trackerLists"

import { useGuild } from "@/components/app/guild-context"
import { ChannelPicker, ChannelSelect, RolePicker } from "@/components/app/pickers"
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert"
import { Button } from "@/components/ui/button"
import { ChoiceCards } from "@/components/ui/choice-cards"
import { Field, FieldContent, FieldDescription, FieldLabel } from "@/components/ui/field"
import { Input } from "@/components/ui/input"
import { Switch } from "@/components/ui/switch"
import { Textarea } from "@/components/ui/textarea"
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip"

export type ChannelMode = "all" | "only" | "except"

/**
 * Where a tracker counts: everywhere, only some channels, or all but some.
 * Soundboard trackers count in voice channels, so they pick and talk about
 * voice channels only.
 */
export function ChannelFilterField({
  mode,
  ids,
  onChange,
  kind,
}: {
  mode: ChannelMode
  ids: string[]
  onChange: (mode: ChannelMode, ids: string[]) => void
  kind?: string
}) {
  const voice = kind === "soundboard"
  const picker = (
    <>
      <ChannelPicker
        id="tracker-channels"
        aria-label={voice ? "Voice channels" : "Channels"}
        value={ids}
        onChange={(next) => onChange(mode, next)}
        voice={voice}
      />
      <FieldDescription>
        {voice
          ? "A category covers every voice channel in it, including new ones."
          : "A category covers every channel in it, including new ones. Threads and forum posts follow their channel."}
      </FieldDescription>
    </>
  )
  return (
    <Field>
      <ChoiceCards
        aria-label={voice ? "Voice channels" : "Channels"}
        value={mode}
        onValueChange={(next) => onChange(next, ids)}
        options={[
          voice
            ? {
                value: "all",
                label: "All voice channels",
                description: "Counts sounds in any voice channel Otto can join.",
              }
            : { value: "all", label: "All channels", description: "Counts everywhere Otto can read." },
          {
            value: "only",
            label: "Only these",
            description: voice
              ? "Counts only in the voice channels you pick."
              : "Counts only in the channels you pick.",
            reveal: picker,
          },
          {
            value: "except",
            label: "All except these",
            description: voice
              ? "Counts in every voice channel but the ones you pick."
              : "Counts everywhere but the channels you pick.",
            reveal: picker,
          },
        ]}
      />
      <FieldDescription>
        {voice
          ? "Otto needs View Channel and Connect in a voice channel to count sounds there, whichever you pick. Changing this keeps counts already made."
          : "Channels hidden from Otto aren't counted, whichever you pick. Changing this keeps counts already made."}
      </FieldDescription>
    </Field>
  )
}

/** A phrase tracker's phrases, one input each, with Add phrase and a remove button on each when there are several. */
export function PhraseListField({ phrases, onChange }: { phrases: string[]; onChange: (phrases: string[]) => void }) {
  const setPhrase = (i: number, phrase: string) => onChange(phrases.map((p, j) => (j === i ? phrase : p)))
  return (
    <Field>
      <FieldLabel htmlFor="tracker-phrase-0">{phrases.length > 1 ? "Phrases" : "Phrase"}</FieldLabel>
      <div className="flex flex-col gap-2">
        {phrases.map((phrase, i) => (
          <div key={i} className="flex gap-2">
            <Input
              id={`tracker-phrase-${i}`}
              aria-label={`Phrase ${i + 1}`}
              maxLength={100}
              value={phrase}
              onChange={(e) => setPhrase(i, e.target.value)}
            />
            {phrases.length > 1 && (
              <Button
                type="button"
                variant="ghost"
                size="icon"
                aria-label={`Remove "${phrase}"`}
                onClick={() => onChange(phrases.filter((_, j) => j !== i))}
              >
                <Icon icon={Cancel01Icon} />
              </Button>
            )}
          </div>
        ))}
        {phrases.length < MAX_PHRASES && (
          <Button type="button" variant="outline" className="w-fit" onClick={() => onChange([...phrases, ""])}>
            <Icon icon={Add01Icon} data-icon="inline-start" />
            Add phrase
          </Button>
        )}
      </div>
      <FieldDescription>
        Matches whole words anywhere in a message, once per message, even if it says several of them. &quot;ayo
        wtf&quot; matches &quot;bro ayo wtf?!&quot; but not &quot;kayo wtf&quot;.
      </FieldDescription>
    </Field>
  )
}

export type TrackerAccess = "everyone" | "roles"

/** Who can react to a reaction tracker: everyone, or bot managers plus chosen roles. */
export function TrackerAccessField({
  access,
  roleIds,
  onChange,
}: {
  access: TrackerAccess
  roleIds: string[]
  onChange: (access: TrackerAccess, roleIds: string[]) => void
}) {
  return (
    <Field>
      <ChoiceCards
        aria-label="Who can react"
        value={access}
        onValueChange={(next) => onChange(next, roleIds)}
        options={[
          { value: "everyone", label: "Everyone", description: "Anyone in the server." },
          {
            value: "roles",
            label: "Managers + roles",
            description: "Bot managers, plus the roles you pick.",
            reveal: (
              <>
                <RolePicker
                  id="tracker-roles"
                  aria-label="Allowed roles"
                  value={roleIds}
                  onChange={(next) => onChange(access, next)}
                />
                <FieldDescription>Leave it empty for bot managers only.</FieldDescription>
              </>
            ),
          },
        ]}
      />
    </Field>
  )
}

export type AnnounceDraft = {
  on: boolean
  channelId: string | null
  template: string
  rescindTemplate: string
  /** Only shown, and only used, while the tracker counts pile-ons against the reactor. */
  pileOnTemplate: string
  /** Same: only while the tracker counts pile-ons against the reactor. */
  pileOnRescindTemplate: string
  ping: boolean
  quote: boolean
}

/**
 * Where announcements go, what they say, and whether they ping. The on/off
 * switch lives with the card. Emoji use trackers announce each use, and have
 * no take-back message: the person who used it is the one who gets the point.
 */
export function AnnounceEditor({
  value,
  onChange,
  emoji,
  name,
  pileOns,
  kind = "reaction",
}: {
  value: AnnounceDraft
  onChange: (value: AnnounceDraft) => void
  emoji: string
  name: string
  /** The tracker counts pile-ons against the reactor, so it gets a pile-on message too. */
  pileOns: boolean
  kind?: string
}) {
  const { channelName } = useGuild()
  const isUse = kind === "emojiUse"
  const sample = {
    emoji,
    name,
    target: "@Sam",
    reactor: isUse ? "@Sam" : "@Maya",
    count: ordinal(12),
    link: value.channelId ? `${channelName(value.channelId)} › message` : "#general › message",
  }
  return (
    <>
      <Field>
        <FieldLabel htmlFor="tracker-announce-channel">Post in</FieldLabel>
        <ChannelSelect
          id="tracker-announce-channel"
          value={value.channelId}
          onChange={(channelId) => onChange({ ...value, channelId })}
        />
      </Field>
      <TemplateField
        id="tracker-announce-message"
        label={isUse ? "When someone uses it" : "When a reaction counts"}
        value={value.template}
        onChange={(template) => onChange({ ...value, template })}
        sample={sample}
        // {reactor} would only repeat {target}: the person who used it gets the point.
        placeholders={isUse ? ANNOUNCE_PLACEHOLDERS.filter((p) => p.key !== "reactor") : undefined}
      />
      {pileOns && (
        <>
          <TemplateField
            id="tracker-announce-pile-on"
            label="When someone piles on"
            value={value.pileOnTemplate}
            onChange={(pileOnTemplate) => onChange({ ...value, pileOnTemplate })}
            sample={{ ...sample, target: sample.reactor, count: ordinal(3) }}
          />
          <TemplateField
            id="tracker-announce-pile-on-rescind"
            label="When someone takes back a pile-on"
            value={value.pileOnRescindTemplate}
            onChange={(pileOnRescindTemplate) => onChange({ ...value, pileOnRescindTemplate })}
            sample={{ ...sample, target: sample.reactor, count: ordinal(2) }}
          />
        </>
      )}
      {!isUse && (
        <TemplateField
          id="tracker-announce-rescind"
          label="When someone takes theirs back"
          value={value.rescindTemplate}
          onChange={(rescindTemplate) => onChange({ ...value, rescindTemplate })}
          sample={{ ...sample, count: ordinal(11) }}
        />
      )}
      <Field orientation="horizontal">
        <FieldContent>
          <FieldLabel htmlFor="tracker-announce-ping">Ping them</FieldLabel>
          <FieldDescription>
            Notify the person who got the point. Off, their name still shows, just without a notification.
          </FieldDescription>
        </FieldContent>
        <Switch
          id="tracker-announce-ping"
          checked={value.ping}
          onCheckedChange={(ping) => onChange({ ...value, ping })}
        />
      </Field>
      <Field orientation="horizontal">
        <FieldContent>
          <FieldLabel htmlFor="tracker-announce-quote">Quote the message</FieldLabel>
          <FieldDescription>
            Show the message that {isUse ? "counted" : "got the reaction"} under the announcement, with who wrote it. Messages from channels not
            everyone can see aren&apos;t quoted, so private text stays private. Every announcement has a button that
            jumps to the message either way.
          </FieldDescription>
        </FieldContent>
        <Switch
          id="tracker-announce-quote"
          checked={value.quote}
          onCheckedChange={(quote) => onChange({ ...value, quote })}
        />
      </Field>
    </>
  )
}

/** An announcement message: placeholder buttons that insert at the cursor, and a preview. */
export function TemplateField({
  id,
  label,
  value,
  onChange,
  sample,
  placeholders = ANNOUNCE_PLACEHOLDERS,
}: {
  id: string
  label: string
  value: string
  onChange: (value: string) => void
  sample: Parameters<typeof renderAnnouncement>[1]
  /** The placeholder buttons to offer. Default: all of them. */
  placeholders?: readonly (typeof ANNOUNCE_PLACEHOLDERS)[number][]
}) {
  const ref = React.useRef<HTMLTextAreaElement>(null)

  const insert = (placeholder: string) => {
    const el = ref.current
    const text = `{${placeholder}}`
    if (!el) return onChange((value + text).slice(0, ANNOUNCE_TEMPLATE_MAX))
    const start = el.selectionStart ?? value.length
    const end = el.selectionEnd ?? start
    onChange((value.slice(0, start) + text + value.slice(end)).slice(0, ANNOUNCE_TEMPLATE_MAX))
    requestAnimationFrame(() => {
      el.focus()
      el.setSelectionRange(start + text.length, start + text.length)
    })
  }

  return (
    <Field>
      <FieldLabel htmlFor={id}>{label}</FieldLabel>
      <Textarea
        ref={ref}
        id={id}
        rows={2}
        maxLength={ANNOUNCE_TEMPLATE_MAX}
        value={value}
        onChange={(e) => onChange(e.target.value)}
      />
      <div className="flex flex-wrap gap-1.5">
        {placeholders.map((p) => (
          <Tooltip key={p.key}>
            <TooltipTrigger
              render={
                <Button type="button" variant="outline" size="xs" className="font-mono" onClick={() => insert(p.key)} />
              }
            >
              {`{${p.key}}`}
            </TooltipTrigger>
            <TooltipContent>Insert {p.description}</TooltipContent>
          </Tooltip>
        ))}
      </div>
      <div className="border bg-muted/40 px-3 py-2 text-sm">
        <span className="text-xs text-muted-foreground">Preview</span>
        <p className="break-words whitespace-pre-wrap">{withBold(renderAnnouncement(value, sample))}</p>
      </div>
    </Field>
  )
}

/** Discord's **bold**, for announcement previews. */
function withBold(text: string) {
  return text.split(/(\*\*[^*]+\*\*)/g).map((part, i) =>
    part.startsWith("**") && part.endsWith("**") && part.length > 4 ? (
      <strong key={i} className="font-semibold">
        {part.slice(2, -2)}
      </strong>
    ) : (
      part
    )
  )
}

/**
 * Channels Otto can see but can't read the history of. Channels hidden from
 * Otto entirely aren't listed: Discord doesn't tell Otto they exist.
 */
export function UnreadableChannels() {
  const { resources } = useGuild()
  const hidden = (resources?.allChannels ?? []).filter((c) => !c.readable && c.type !== 4)
  if (hidden.length === 0) return null
  const shown = hidden.slice(0, 6).map((c) => `#${c.name}`)
  const list =
    hidden.length > shown.length ? `${shown.join(", ")} and ${hidden.length - shown.length} more` : shown.join(", ")
  return (
    <Alert variant="warning">
      <Icon icon={ViewOffSlashIcon} />
      <AlertTitle>
        Otto can&apos;t read {hidden.length} channel{hidden.length === 1 ? "" : "s"}
      </AlertTitle>
      <AlertDescription>
        Reactions and messages in {list} aren&apos;t counted.{" "}
        {allowOttoText(["View Channel", "Read Message History"], hidden.length === 1 ? shown[0] : "each channel")} If
        they&apos;re private on purpose, you can ignore this.
      </AlertDescription>
    </Alert>
  )
}
