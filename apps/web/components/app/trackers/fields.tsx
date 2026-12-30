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
import { MAX_EMOJIS, MAX_PHRASES } from "@repo/backend/convex/lib/trackerLists"

import { EmojiField, EmojiListField } from "@/components/app/emoji"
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
import { cn } from "@/lib/utils"

export type ChannelMode = "all" | "only" | "except"

/**
 * Where a tracker counts: everywhere, only some channels, or all but some.
 * Soundboard trackers count in voice channels, so they pick and talk about
 * voice channels only.
 */
export function ChannelFilterField({
  label,
  mode,
  ids,
  onChange,
  kind,
}: {
  /** Shown above the choices, where the card's title doesn't already say what they are. */
  label?: string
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
          ? "Categories include voice channels added later."
          : "Categories include channels added later. Threads and forum posts follow their channel."}
      </FieldDescription>
    </>
  )
  return (
    <Field>
      {label && <FieldLabel>{label}</FieldLabel>}
      <ChoiceCards
        aria-label={label ?? (voice ? "Voice channels" : "Channels")}
        value={mode}
        onValueChange={(next) => onChange(next, ids)}
        options={[
          voice
            ? {
                value: "all",
                label: "All voice channels",
                description: "Any voice channel Otto can join.",
              }
            : { value: "all", label: "All channels", description: "Everywhere Otto can read." },
          {
            value: "only",
            label: voice ? "Only these categories or channels" : "Only these",
            reveal: picker,
          },
          {
            value: "except",
            label: "All except these",
            reveal: picker,
          },
        ]}
      />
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
        Whole words only, once per message. &quot;ayo wtf&quot; matches &quot;bro ayo wtf?!&quot; but not &quot;kayo
        wtf&quot;.
      </FieldDescription>
    </Field>
  )
}

/**
 * A tracker's name, with the emoji shown beside it for the kinds that don't
 * count an emoji (`icon`). It says "Icon" so nobody takes it for what's counted.
 */
export function NameFields({
  idPrefix,
  name,
  onNameChange,
  nameHint,
  placeholder,
  icon,
  onIconChange,
}: {
  idPrefix: string
  name: string
  onNameChange: (name: string) => void
  nameHint?: string
  placeholder?: string
  /** Leave out for trackers that count emoji: the first one they count is shown. */
  icon?: string
  onIconChange?: (icon: string) => void
}) {
  const hasIcon = icon !== undefined && onIconChange !== undefined
  return (
    <div className={cn("grid gap-x-4 gap-y-6", hasIcon && "sm:grid-cols-[1fr_12rem]")}>
      <Field>
        <FieldLabel htmlFor={`${idPrefix}-name`}>Name</FieldLabel>
        <Input
          id={`${idPrefix}-name`}
          required
          maxLength={32}
          value={name}
          onChange={(e) => onNameChange(e.target.value)}
          placeholder={placeholder}
        />
        {nameHint && <FieldDescription>{nameHint}</FieldDescription>}
      </Field>
      {hasIcon && (
        <Field>
          <FieldLabel htmlFor={`${idPrefix}-icon`}>Icon</FieldLabel>
          <EmojiField id={`${idPrefix}-icon`} value={icon} onChange={onIconChange} />
          <FieldDescription>Only shown next to its name.</FieldDescription>
        </Field>
      )}
    </div>
  )
}

/** The emoji a reaction or emoji use tracker counts, and for emoji use, whether reactions count too. */
export function CountedEmojiFields({
  idPrefix,
  kind,
  emojis,
  onEmojisChange,
  countReactions,
  onCountReactionsChange,
}: {
  idPrefix: string
  kind: "reaction" | "emojiUse"
  emojis: string[]
  onEmojisChange: (emojis: string[]) => void
  countReactions: boolean
  onCountReactionsChange: (on: boolean) => void
}) {
  return (
    <>
      <Field>
        <FieldLabel htmlFor={`${idPrefix}-emoji`}>Emoji to count</FieldLabel>
        <EmojiListField id={`${idPrefix}-emoji`} value={emojis} max={MAX_EMOJIS} onChange={onEmojisChange} />
        <FieldDescription>
          {kind === "emojiUse"
            ? "Using any of these counts, once per message. The first is shown next to its name."
            : "Any of these counts, once per person on each message. The first is shown next to its name."}
        </FieldDescription>
      </Field>
      {kind === "emojiUse" && (
        <Field orientation="horizontal">
          <FieldContent>
            <FieldLabel htmlFor={`${idPrefix}-count-reactions`}>Count reactions too</FieldLabel>
            <FieldDescription>
              Reacting to someone else&apos;s message earns a point too, once per message.
            </FieldDescription>
          </FieldContent>
          <Switch
            id={`${idPrefix}-count-reactions`}
            checked={countReactions}
            onCheckedChange={onCountReactionsChange}
          />
        </Field>
      )}
    </>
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
          { value: "everyone", label: "Everyone" },
          {
            value: "roles",
            label: "Server admins and these roles",
            reveal: (
              <>
                <RolePicker
                  id="tracker-roles"
                  aria-label="Allowed roles"
                  value={roleIds}
                  onChange={(next) => onChange(access, next)}
                />
                <FieldDescription>Leave it empty for server admins only.</FieldDescription>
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
          label="When someone takes back a reaction"
          value={value.rescindTemplate}
          onChange={(rescindTemplate) => onChange({ ...value, rescindTemplate })}
          sample={{ ...sample, count: ordinal(11) }}
        />
      )}
      <Field orientation="horizontal">
        <FieldContent>
          <FieldLabel htmlFor="tracker-announce-ping">Ping them</FieldLabel>
          <FieldDescription>Notify the person who got the point.</FieldDescription>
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
            Show it under the announcement, unless it&apos;s from a channel not everyone can see.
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
        that&apos;s on purpose, you can ignore this.
      </AlertDescription>
    </Alert>
  )
}
