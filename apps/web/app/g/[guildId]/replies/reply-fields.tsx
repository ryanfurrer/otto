"use client"

import * as React from "react"
import Link from "next/link"
import { useAction } from "convex/react"
import { api } from "@repo/backend/convex/_generated/api"
import type { FunctionReturnType } from "convex/server"
import {
  CHAT_REPLY,
  chanceLabel,
  cooldownLabel,
  inARowLabel,
  MEMBER_REPLY,
  normalizeForMatch,
  REPLY_LIMITS,
} from "@repo/backend/convex/lib/replies"
import { AiMagicIcon } from "@hugeicons/core-free-icons"

import { useGuild } from "@/components/app/guild-context"
import { TEXT_LINK } from "@/components/app/links"
import { PhraseInput } from "@/components/app/phrase-input"
import { MemberPicker, type PickedMember } from "@/components/app/pickers"
import { ChannelFilterField, type ChannelMode } from "@/components/app/trackers/fields"
import { Button } from "@/components/ui/button"
import { Field, FieldContent, FieldDescription, FieldLabel, FieldTitle } from "@/components/ui/field"
import { Icon } from "@/components/ui/icon"
import { Input } from "@/components/ui/input"
import { SegmentedControl } from "@/components/ui/segmented-control"
import { Select, SelectContent, SelectGroup, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"
import { Spinner } from "@/components/ui/spinner"
import { Switch } from "@/components/ui/switch"
import { toast } from "@/components/ui/toast"
import { track } from "@/lib/analytics"
import { errorMessage } from "@/lib/errors"
import { cn } from "@/lib/utils"

export type Data = FunctionReturnType<typeof api.replies.list>
export type Reply = Data["replies"][number]

export const WRAPPING_BUTTON = "h-auto max-w-full py-0.5 whitespace-normal"

function SuggestPhrases({
  draft,
  onSuggested,
}: {
  draft: { name: string; reply: string; triggers: string[] }
  onSuggested: (phrases: string[]) => void
}) {
  const { guildId } = useGuild()
  const suggest = useAction(api.aiHelpers.replyTriggers)
  const [pending, setPending] = React.useState(false)
  const ready = (draft.name.trim() || draft.reply.trim()) && draft.triggers.length < REPLY_LIMITS.triggers

  return (
    <Button
      type="button"
      variant="ghost"
      size="xs"
      disabled={pending || !ready}
      className={cn(WRAPPING_BUTTON, "min-h-6")}
      onClick={async () => {
        setPending(true)
        try {
          const { phrases } = await suggest({
            guildId,
            name: draft.name,
            reply: draft.reply,
            current: draft.triggers,
          })
          track("saved_reply_triggers_suggested", { suggested: phrases.length })
          if (phrases.length === 0) toast.add({ title: "No new phrases to suggest", type: "info" })
          onSuggested(phrases)
        } catch (error) {
          toast.add({ title: "Couldn't suggest phrases", description: errorMessage(error), type: "error" })
        } finally {
          setPending(false)
        }
      }}
    >
      {pending ? <Spinner data-icon="inline-start" /> : <Icon icon={AiMagicIcon} data-icon="inline-start" />}
      Suggest with AI
    </Button>
  )
}

/** Three more variations in the tone of the ones written, for the manager to edit or delete. */
function SuggestVariations({
  draft,
  onSuggested,
}: {
  draft: { name: string; reply: string; alternatives: string[] }
  onSuggested: (replies: string[]) => void
}) {
  const { guildId } = useGuild()
  const suggest = useAction(api.aiHelpers.replyVariations)
  const [pending, setPending] = React.useState(false)
  const count = 1 + draft.alternatives.filter((t) => t.trim()).length
  const ready = draft.reply.trim() && count < REPLY_LIMITS.variants

  return (
    <Button
      type="button"
      variant="ghost"
      size="sm"
      disabled={pending || !ready}
      className={cn(WRAPPING_BUTTON, "min-h-7")}
      onClick={async () => {
        setPending(true)
        try {
          const { replies } = await suggest({
            guildId,
            name: draft.name,
            variants: [draft.reply, ...draft.alternatives],
          })
          if (replies.length === 0) toast.add({ title: "No new replies to suggest", type: "info" })
          onSuggested(replies)
        } catch (error) {
          toast.add({ title: "Couldn't suggest replies", description: errorMessage(error), type: "error" })
        } finally {
          setPending(false)
        }
      }}
    >
      {pending ? <Spinner data-icon="inline-start" /> : <Icon icon={AiMagicIcon} data-icon="inline-start" />}
      Suggest with AI
    </Button>
  )
}

type Who = "anyone" | "members"
type Listens = "mentions" | "any"

export const BLANK_DRAFT = {
  name: "",
  triggers: [] as string[],
  reply: "",
  alternatives: [] as string[],
  enabled: true,
  who: "anyone" as Who,
  members: [] as PickedMember[],
  listens: "mentions" as Listens,
  repliesBeforeRest: CHAT_REPLY.defaultInARow as number,
  aiAdapts: false,
  channelMode: "all" as ChannelMode,
  channelIds: [] as string[],
  chance: MEMBER_REPLY.defaultChance as number,
  cooldownMinutes: MEMBER_REPLY.defaultCooldownMinutes as number,
}

export type Draft = typeof BLANK_DRAFT

export function draftOf(reply: Reply): Draft {
  return {
    name: reply.name,
    triggers: reply.triggers,
    reply: reply.reply,
    alternatives: reply.alternatives,
    enabled: reply.enabled,
    who: reply.members.length > 0 ? "members" : "anyone",
    members: reply.members,
    chance: reply.chance ?? BLANK_DRAFT.chance,
    cooldownMinutes: reply.cooldownMinutes ?? BLANK_DRAFT.cooldownMinutes,
    listens: reply.anyMessage ? "any" : "mentions",
    repliesBeforeRest: reply.repliesBeforeRest ?? BLANK_DRAFT.repliesBeforeRest,
    aiAdapts: reply.aiAdapts,
    channelMode: reply.channelMode,
    channelIds: reply.channelIds,
  }
}

const LISTENS_OPTIONS = [
  { value: "mentions", label: "@Otto messages" },
  { value: "any", label: "Any message" },
] as const

const WHO_OPTIONS = [
  { value: "anyone", label: "Anyone" },
  { value: "members", label: "Chosen members" },
] as const

const CHANCE_ITEMS = MEMBER_REPLY.chances.map((value) => ({ value, label: chanceLabel(value) }))
const COOLDOWN_ITEMS = MEMBER_REPLY.cooldowns.map((value) => ({ value, label: cooldownLabel(value) }))

const REST_ITEMS = CHAT_REPLY.cooldowns.map((value) => ({ value, label: cooldownLabel(value) }))
const IN_A_ROW_ITEMS = CHAT_REPLY.inARow.map((value) => ({ value, label: inARowLabel(value) }))

/** Switch what a reply listens to. The pace moves to the new kind's defaults, unless someone chose their own. */
function listenTo(draft: Draft, listens: Listens): Draft {
  const [from, to] = listens === "any" ? [MEMBER_REPLY, CHAT_REPLY] : [CHAT_REPLY, MEMBER_REPLY]
  return {
    ...draft,
    listens,
    chance: draft.chance === from.defaultChance ? to.defaultChance : draft.chance,
    cooldownMinutes:
      listens === "any" && draft.cooldownMinutes < CHAT_REPLY.minCooldownMinutes
        ? CHAT_REPLY.defaultCooldownMinutes
        : draft.cooldownMinutes,
  }
}

/** A choice from a short list of numbers, with the saved value kept if it isn't one of them. */
function NumberSelect({
  id,
  items,
  value,
  label,
  onChange,
}: {
  id: string
  items: { value: number; label: string }[]
  value: number
  label: (value: number) => string
  onChange: (value: number) => void
}) {
  const all = items.some((i) => i.value === value) ? items : [...items, { value, label: label(value) }]
  return (
    <Select items={all} value={value} onValueChange={(v) => onChange(v as number)}>
      <SelectTrigger id={id} className="w-full">
        <SelectValue />
      </SelectTrigger>
      <SelectContent>
        <SelectGroup>
          {all.map((item) => (
            <SelectItem key={item.value} value={item.value}>
              {item.label}
            </SelectItem>
          ))}
        </SelectGroup>
      </SelectContent>
    </Select>
  )
}

/** How often a reply fires and how long it waits after, for member and any-message replies. */
export function PaceFields({ id, draft, onChange }: { id: string; draft: Draft; onChange: (draft: Draft) => void }) {
  const anyMessage = draft.listens === "any"
  const howOften = (
    <Field>
      <FieldLabel htmlFor={`reply-chance-${id}`}>How often</FieldLabel>
      <NumberSelect
        id={`reply-chance-${id}`}
        items={CHANCE_ITEMS}
        value={draft.chance}
        label={chanceLabel}
        onChange={(chance) => onChange({ ...draft, chance })}
      />
    </Field>
  )
  return (
    <>
      {anyMessage && howOften}
      <Field>
        <div className="grid gap-4 sm:grid-cols-2">
          {anyMessage ? (
            <Field>
              <FieldLabel htmlFor={`reply-row-${id}`}>Rest after</FieldLabel>
              <NumberSelect
                id={`reply-row-${id}`}
                items={IN_A_ROW_ITEMS}
                value={draft.repliesBeforeRest}
                label={inARowLabel}
                onChange={(repliesBeforeRest) => onChange({ ...draft, repliesBeforeRest })}
              />
            </Field>
          ) : (
            howOften
          )}
          <Field>
            <FieldLabel htmlFor={`reply-wait-${id}`}>{anyMessage ? "Rest for" : "Then wait"}</FieldLabel>
            <NumberSelect
              id={`reply-wait-${id}`}
              items={anyMessage ? REST_ITEMS : COOLDOWN_ITEMS}
              value={draft.cooldownMinutes}
              label={cooldownLabel}
              onChange={(cooldownMinutes) => onChange({ ...draft, cooldownMinutes })}
            />
          </Field>
        </div>
        <FieldDescription>
          {anyMessage
            ? "The whole server shares the rest, so Otto doesn't take over a chat."
            : "All the chosen members share the wait. When Otto skips this reply, it answers as usual."}
        </FieldDescription>
      </Field>
    </>
  )
}

type FieldProps = { id: string; draft: Draft; onChange: React.Dispatch<React.SetStateAction<Draft>> }

export function NameField({ id, draft, onChange, placeholder = "Artist role" }: FieldProps & { placeholder?: string }) {
  return (
    <Field>
      <FieldLabel htmlFor={`reply-name-${id}`}>Name</FieldLabel>
      <Input
        id={`reply-name-${id}`}
        value={draft.name}
        maxLength={REPLY_LIMITS.name}
        placeholder={placeholder}
        onChange={(e) => onChange({ ...draft, name: e.target.value })}
      />
      <FieldDescription>Members don&apos;t see this.</FieldDescription>
    </Field>
  )
}

export function ListensField({ id, draft, onChange }: FieldProps) {
  return (
    <Field>
      <FieldTitle id={`reply-listens-${id}`}>Which messages</FieldTitle>
      <SegmentedControl
        aria-labelledby={`reply-listens-${id}`}
        value={draft.listens}
        onValueChange={(listens) => onChange(listenTo(draft, listens))}
        options={LISTENS_OPTIONS}
      />
    </Field>
  )
}

export function WhoFields({ id, draft, onChange }: FieldProps) {
  return (
    <>
      <Field>
        <FieldTitle id={`reply-who-${id}`}>Who it answers</FieldTitle>
        <SegmentedControl
          aria-labelledby={`reply-who-${id}`}
          value={draft.who}
          onValueChange={(who) => onChange({ ...draft, who })}
          options={WHO_OPTIONS}
        />
      </Field>
      {draft.who === "members" && (
        <Field>
          <FieldLabel htmlFor={`reply-members-${id}`}>Members</FieldLabel>
          <MemberPicker
            id={`reply-members-${id}`}
            value={draft.members}
            max={MEMBER_REPLY.members}
            onChange={(members) => onChange({ ...draft, members })}
          />
        </Field>
      )}
    </>
  )
}

export function WhereField({ draft, onChange, label }: Omit<FieldProps, "id"> & { label?: string }) {
  return (
    <ChannelFilterField
      label={label}
      mode={draft.channelMode}
      ids={draft.channelIds}
      onChange={(channelMode, channelIds) => onChange({ ...draft, channelMode, channelIds })}
    />
  )
}

export function PhraseSuggestions({ draft, onChange }: Omit<FieldProps, "id">) {
  return (
    <SuggestPhrases
      draft={draft}
      onSuggested={(phrases) =>
        onChange((d) => ({ ...d, triggers: [...d.triggers, ...phrases].slice(0, REPLY_LIMITS.triggers) }))
      }
    />
  )
}

export function PhraseBox({ id, draft, onChange }: FieldProps) {
  return (
    <PhraseInput
      id={`reply-phrases-${id}`}
      value={draft.triggers}
      onChange={(triggers) => onChange({ ...draft, triggers })}
      max={REPLY_LIMITS.triggers}
      maxLength={REPLY_LIMITS.trigger}
      sameAs={normalizeForMatch}
      placeholder={draft.listens === "any" ? "good bot" : draft.who === "members" ? "Anything they say" : "artist role"}
    />
  )
}

export function VariationSuggestions({ draft, onChange }: Omit<FieldProps, "id">) {
  return (
    <SuggestVariations
      draft={draft}
      onSuggested={(replies) =>
        onChange((d) => ({
          ...d,
          alternatives: [...d.alternatives.filter((t) => t.trim()), ...replies].slice(0, REPLY_LIMITS.variants - 1),
        }))
      }
    />
  )
}

export function AiField({ id, draft, onChange, aiReady }: FieldProps & { aiReady: boolean }) {
  const { guildId } = useGuild()
  return (
    <Field orientation="horizontal" data-disabled={!aiReady || undefined}>
      <FieldContent>
        <FieldLabel htmlFor={`reply-ai-${id}`}>Let AI adapt this reply</FieldLabel>
        <FieldDescription>
          {aiReady ? (
            <>
              Otto writes one that fits the chat, in the tone of yours and with its{" "}
              <Link href={`/g/${guildId}/settings#personality`} className={TEXT_LINK}>
                personality
              </Link>
              . The message and up to 10 before it go to Claude.
            </>
          ) : (
            <>
              Needs AI answers, which are off.{" "}
              <Link href={`/g/${guildId}/settings#ai`} className={TEXT_LINK}>
                Turn them on in Settings
              </Link>
              .
            </>
          )}
        </FieldDescription>
      </FieldContent>
      <Switch
        id={`reply-ai-${id}`}
        checked={draft.aiAdapts}
        disabled={!aiReady}
        onCheckedChange={(aiAdapts) => onChange({ ...draft, aiAdapts })}
      />
    </Field>
  )
}
