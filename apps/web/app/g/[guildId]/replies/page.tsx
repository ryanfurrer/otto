"use client"

import * as React from "react"
import Link from "next/link"
import { useAction, useMutation, useQuery } from "convex/react"
import { api } from "@repo/backend/convex/_generated/api"
import type { FunctionReturnType } from "convex/server"
import {
  CHAT_REPLY,
  chanceLabel,
  cooldownLabel,
  inARowLabel,
  matchReply,
  MEMBER_REPLY,
  normalizeForMatch,
  pickVariant,
  REPLY_LIMITS,
  replyVariants,
} from "@repo/backend/convex/lib/replies"
import { insertAtCursor } from "@/lib/insert-at-cursor"
import { Icon } from "@/components/ui/icon"
import {
  Add01Icon,
  AiMagicIcon,
  Cancel01Icon,
  Delete02Icon,
  Message01Icon,
  PencilEdit01Icon,
  ShuffleIcon,
  Tick02Icon,
  UserIcon,
} from "@hugeicons/core-free-icons"

import { DiscordReplyPreview } from "@/components/app/discord-preview"
import { TEXT_LINK } from "@/components/app/links"
import { useGuild } from "@/components/app/guild-context"
import { MemberPicker, type PickedMember } from "@/components/app/pickers"
import { RowActions } from "@/components/app/row-actions"
import { ListLimitFooter } from "@/components/app/list-limit"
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
import { ChannelFilterField, type ChannelMode } from "@/components/app/trackers/fields"
import { ClampedChips } from "@/components/app/clamped-chips"
import { EmojiField, EmojiText } from "@/components/app/emoji"
import { PhraseInput } from "@/components/app/phrase-input"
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
import { Field, FieldContent, FieldDescription, FieldGroup, FieldLabel, FieldTitle } from "@/components/ui/field"
import { Input } from "@/components/ui/input"
import { SegmentedControl } from "@/components/ui/segmented-control"
import { Select, SelectContent, SelectGroup, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"
import { Item, ItemContent, ItemDescription, ItemGroup, ItemMedia, ItemTitle } from "@/components/ui/item"
import { Skeleton } from "@/components/ui/skeleton"
import { Spinner } from "@/components/ui/spinner"
import { Switch } from "@/components/ui/switch"
import { Textarea } from "@/components/ui/textarea"
import { toast } from "@/components/ui/toast"
import { track } from "@/lib/analytics"
import { errorMessage } from "@/lib/errors"
import { useControlledOpen } from "@/lib/use-controlled-open"
import { cn } from "@/lib/utils"

type Data = FunctionReturnType<typeof api.replies.list>
type Reply = Data["replies"][number]

export default function SavedRepliesPage() {
  const { guildId } = useGuild()
  const data = useQuery(api.replies.list, { guildId })
  const full = !!data && data.replies.length >= data.max

  const aiReady = !!data && data.aiAnswers && data.aiAvailable
  const newButton = (
    <ReplyDialog
      aiReady={aiReady}
      trigger={
        <Button disabled={!data || full}>
          <Icon icon={Add01Icon} data-icon="inline-start" />
          New reply
        </Button>
      }
    />
  )

  return (
    <div className="flex max-w-3xl flex-col gap-10">
      <div className="flex flex-col gap-6">
        <div className="flex flex-wrap items-end justify-between gap-4">
          <p className="max-w-prose text-sm text-pretty text-muted-foreground">
            Answers you write yourself. Otto checks them first when someone asks @Otto something or replies to one of
            its answers. A reply can also listen to every message.
          </p>
          {data && data.replies.length > 0 && newButton}
        </div>

        {data && data.replies.length > 0 && <TryQuestion data={data} />}

        {data === undefined ? (
          <>
            <Skeleton className="h-20" />
            <Skeleton className="h-20" />
          </>
        ) : data.replies.length === 0 ? (
          <Empty className="border">
            <EmptyHeader>
              <EmptyMedia variant="icon">
                <Icon icon={Message01Icon} />
              </EmptyMedia>
              <EmptyTitle>No saved replies yet</EmptyTitle>
              <EmptyDescription>
                For example, when someone asks &quot;how do I get the artist role?&quot;, Otto tells them the steps.
              </EmptyDescription>
            </EmptyHeader>
            <EmptyContent>{newButton}</EmptyContent>
          </Empty>
        ) : (
          <>
            <ItemGroup>
              {data.replies.map((reply) => (
                <ReplyRow key={reply._id} reply={reply} aiReady={aiReady} />
              ))}
            </ItemGroup>
            <ListLimitFooter count={data.replies.length} max={data.max} things="saved replies" />
          </>
        )}
      </div>

      {data && <AiAnswersStatus data={data} />}
    </div>
  )
}

// ------------------------------------------------------------ AI answers

/** Whether "@Otto" questions no reply covers get an AI answer. The switch is on Settings. */
function AiAnswersStatus({ data }: { data: Data }) {
  const { guildId } = useGuild()
  const [status, link, section] = data.aiAnswers
    ? ["AI answers are on for questions no reply matches.", "Change this in Settings", "ai-answers"]
    : ["AI answers are off.", "Turn them on in Settings", "ai"]
  return (
    <p className="max-w-prose text-sm text-pretty text-muted-foreground">
      {status}{" "}
      <Link href={`/g/${guildId}/settings#${section}`} className={TEXT_LINK}>
        {link}
      </Link>
      .
    </p>
  )
}

// ------------------------------------------------------------ try a question

function TryQuestion({ data }: { data: Data }) {
  const [question, setQuestion] = React.useState("")
  // Which variation of the matched reply is on show. It starts on the first, and Shuffle picks another.
  const [shown, setShown] = React.useState<{ id: string; index: number } | null>(null)
  const match = question.trim() ? matchReply(question, data.replies) : null
  const variants = match ? replyVariants(match.reply) : []
  const index = match && shown?.id === match.reply._id && shown.index < variants.length ? shown.index : 0
  const offMatch =
    question.trim() && !match
      ? matchReply(
          question,
          data.replies.map((r) => ({ ...r, enabled: true }))
        )
      : null

  let result: React.ReactNode = null
  if (match) {
    result = (
      <>
        <Icon icon={Tick02Icon} className="size-4 shrink-0 text-success" />
        <span>
          Saved reply: <span className="font-medium text-foreground">{match.reply.name}</span> (it heard &quot;
          {match.trigger}&quot;)
        </span>
      </>
    )
  } else if (question.trim()) {
    const fallback =
      data.aiAnswers && data.aiAvailable ? "Otto would answer with AI." : "Otto would show what it can do instead."
    result = (
      <span>
        No saved reply matches.{" "}
        {offMatch && (
          <>
            <span className="font-medium text-foreground">{offMatch.reply.name}</span> would, but it&apos;s off.{" "}
          </>
        )}
        {fallback}
      </span>
    )
  }

  return (
    <Field>
      <FieldLabel htmlFor="try-question">Try a question</FieldLabel>
      <Input
        id="try-question"
        placeholder="how do I get the artist role?"
        value={question}
        maxLength={1000}
        onChange={(e) => setQuestion(e.target.value)}
      />
      {result ? (
        <p className="flex items-center gap-1.5 text-sm text-muted-foreground" aria-live="polite">
          {result}
        </p>
      ) : (
        <FieldDescription>
          See which reply Otto picks. Replies for chosen members aren&apos;t tested here.
        </FieldDescription>
      )}
      {match && (
        <div className="flex flex-col gap-1.5 border-s-2 ps-3">
          <p className="line-clamp-3 text-sm text-pretty whitespace-pre-line">
            <EmojiText text={plainText(variants[index])} />
          </p>
          {variants.length > 1 && (
            <div className="flex flex-wrap items-center gap-2">
              <Button
                type="button"
                variant="ghost"
                size="xs"
                onClick={() => setShown({ id: match.reply._id, index: pickVariant(variants.length, index) })}
              >
                <Icon icon={ShuffleIcon} data-icon="inline-start" />
                Shuffle
              </Button>
              <span className="text-xs text-muted-foreground tabular-nums">
                Reply {index + 1} of {variants.length}. Otto picks one at random each time.
              </span>
            </div>
          )}
        </div>
      )}
    </Field>
  )
}

// ------------------------------------------------------------ list

/** A reply without Discord's markdown marks, for the one-line preview in the list. */
function plainText(text: string) {
  return text
    .replace(/\[([^\]]+)\]\([^)]+\)/g, "$1")
    .replace(/(\*\*|__|~~|`)(.+?)\1/g, "$2")
    .replace(/(^|\W)[*_]([^*_\s][^*_]*)[*_](?=\W|$)/g, "$1$2")
    .replace(/\s+/g, " ")
}

/** "1 in 3 times, then waits 10 minutes.", or "Any message, every time. Rests 10 minutes after 5 replies." */
function paceRule(reply: Reply, aiReady: boolean) {
  if (reply.anyMessage) {
    const rest = `Rests ${cooldownLabel(reply.cooldownMinutes)} after ${inARowLabel(reply.repliesBeforeRest ?? CHAT_REPLY.defaultInARow)}`
    const ai = reply.aiAdapts && aiReady ? " Adapted by AI." : ""
    return `Any message, ${chanceLabel(reply.chance).toLowerCase()}. ${rest}.${ai}`
  }
  const wait = reply.cooldownMinutes ? `, then waits ${cooldownLabel(reply.cooldownMinutes)}` : ", with no wait"
  return `${chanceLabel(reply.chance)}${wait}.`
}

function ReplyRow({ reply, aiReady }: { reply: Reply; aiReady: boolean }) {
  const { guildId, resources } = useGuild()
  const forMembers = reply.members.length > 0
  const channelName = (id: string) => {
    const channel = resources?.allChannels.find((c) => c.id === id)
    return channel ? (channel.type === 4 ? channel.name : `#${channel.name}`) : "a deleted channel"
  }
  const setEnabled = useMutation(api.replies.setEnabled)
  const [editing, setEditing] = React.useState(false)
  const [removing, setRemoving] = React.useState(false)
  const toggle = async (enabled: boolean) => {
    try {
      await setEnabled({ guildId, replyId: reply._id, enabled })
      track("saved_reply_toggled", { on: enabled })
    } catch (error) {
      toast.add({ title: "Couldn't update", description: errorMessage(error), type: "error" })
    }
  }

  return (
    <Item variant="outline">
      <ItemMedia variant="icon">
        <Icon icon={forMembers ? UserIcon : Message01Icon} />
      </ItemMedia>
      <ItemContent className="min-w-0 gap-2">
        <ItemTitle>
          {reply.name}
          {!reply.enabled && <Badge variant="outline">Off</Badge>}
        </ItemTitle>
        <ClampedChips
          chips={[
            ...reply.members.map((member) => ({
              key: `member:${member.userId}`,
              text: member.name,
              node: (
                <Badge variant="outline" className="font-normal">
                  <Icon icon={UserIcon} data-icon="inline-start" />
                  {member.name}
                </Badge>
              ),
            })),
            ...reply.triggers.map((trigger) => ({
              key: `phrase:${trigger}`,
              text: trigger,
              node: (
                <Badge variant="secondary" className="font-normal">
                  {trigger}
                </Badge>
              ),
            })),
          ]}
        />
        {/* One line, cut with an ellipsis. A line clamp hides the rest on a second line, where an emoji pokes
            up into the clip margin, and it pulls the next line closer. */}
        <ItemDescription className="line-clamp-none truncate text-nowrap">
          <EmojiText text={plainText(reply.reply)} />
        </ItemDescription>
        {reply.alternatives.length > 0 && (
          <ItemDescription>
            +{reply.alternatives.length} more {reply.alternatives.length === 1 ? "reply" : "replies"}
          </ItemDescription>
        )}
        {(forMembers || reply.anyMessage) && <ItemDescription>{paceRule(reply, aiReady)}</ItemDescription>}
        {resources && reply.channelMode !== "all" && (
          <ItemDescription>
            {reply.channelMode === "only" ? "Only in" : "Everywhere except"}{" "}
            {reply.channelIds.map(channelName).join(", ")}
          </ItemDescription>
        )}
      </ItemContent>
      <RowActions
        actions={[
          { label: "Edit", icon: PencilEdit01Icon, onSelect: () => setEditing(true) },
          { label: "Delete", icon: Delete02Icon, onSelect: () => setRemoving(true), destructive: true },
        ]}
      >
        <Switch
          checked={reply.enabled}
          onCheckedChange={(enabled) => void toggle(enabled)}
          aria-label={reply.name}
          className="ms-2"
        />
      </RowActions>
      <ReplyDialog aiReady={aiReady} reply={reply} open={editing} onOpenChange={setEditing} />
      <RemoveReply reply={reply} open={removing} onOpenChange={setRemoving} />
    </Item>
  )
}

// ------------------------------------------------------------ editor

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

/**
 * One reply text: a label row with the emoji picker (and Remove, for the extra
 * variations), the box, and the 2,000 character check. Emoji go in where the
 * cursor was, and the cursor ends up after them.
 */
function ReplyTextField({
  id,
  label,
  value,
  onChange,
  onRemove,
  hint,
}: {
  id: string
  label: string
  value: string
  onChange: (value: string) => void
  onRemove?: () => void
  hint?: string
}) {
  const box = React.useRef<HTMLTextAreaElement>(null)
  const caret = React.useRef<number | null>(null)
  const insertEmoji = (emoji: string) => {
    const at = insertAtCursor(
      value,
      box.current?.selectionStart ?? value.length,
      box.current?.selectionEnd ?? value.length,
      emoji
    )
    caret.current = at.caret
    onChange(at.text)
  }
  React.useLayoutEffect(() => {
    if (caret.current === null) return
    box.current?.setSelectionRange(caret.current, caret.current)
    caret.current = null
  }, [value])
  const tooLong = value.length > REPLY_LIMITS.reply

  return (
    <Field>
      <div className="flex items-center justify-between gap-2">
        <FieldLabel htmlFor={id}>{label}</FieldLabel>
        <div className="flex items-center gap-1">
          <EmojiField compact animated value="" placeholder="Add emoji" finalFocus={box} onChange={insertEmoji} />
          {onRemove && (
            <Button
              type="button"
              variant="ghost"
              size="icon-xs"
              aria-label={`Remove ${label.toLowerCase()}`}
              onClick={onRemove}
            >
              <Icon icon={Cancel01Icon} />
            </Button>
          )}
        </div>
      </div>
      <Textarea
        id={id}
        ref={box}
        value={value}
        className="min-h-24"
        placeholder={onRemove ? "Another way to say it." : "Post 3 pieces in #art-showcase, then ask in #mod-help."}
        onChange={(e) => onChange(e.target.value)}
        aria-invalid={tooLong}
      />
      {(tooLong || hint) && (
        <FieldDescription className={cn(tooLong && "text-destructive")}>
          {tooLong
            ? `Discord messages can be ${REPLY_LIMITS.reply.toLocaleString()} characters at most. This one is ${value.length.toLocaleString()}.`
            : hint}
        </FieldDescription>
      )}
    </Field>
  )
}

type Who = "anyone" | "members"
type Listens = "mentions" | "any"

const BLANK_DRAFT = {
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

type Draft = typeof BLANK_DRAFT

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
function PaceFields({ id, draft, onChange }: { id: string; draft: Draft; onChange: (draft: Draft) => void }) {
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

/** New and Edit for a saved reply: the form, with a Discord preview beside it on wider screens. */
function ReplyDialog({
  aiReady,
  reply,
  trigger,
  ...control
}: {
  /** AI answers are on in this server, so AI can adapt replies. */
  aiReady: boolean
  reply?: Reply
  trigger?: React.ReactElement
  open?: boolean
  onOpenChange?: (open: boolean) => void
}) {
  const { guildId, resources } = useGuild()
  const save = useMutation(api.replies.save)
  const [open, setOpen] = useControlledOpen(control)
  const [draft, setDraft] = React.useState(BLANK_DRAFT)
  const [pending, setPending] = React.useState(false)

  // Fill the form each time the dialog opens, however it was opened.
  const [filledFor, setFilledFor] = React.useState(false)
  if (open !== filledFor) {
    setFilledFor(open)
    if (open) {
      setDraft(
        reply
          ? {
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
          : BLANK_DRAFT
      )
    }
  }

  // The preview shows one variation, and Shuffle picks another.
  const [previewIndex, setPreviewIndex] = React.useState(0)

  const channelNames = React.useMemo(() => resources?.allChannels.map((c) => c.name) ?? [], [resources])
  const tooLong =
    draft.reply.length > REPLY_LIMITS.reply || draft.alternatives.some((t) => t.length > REPLY_LIMITS.reply)
  const variants = [draft.reply, ...draft.alternatives.filter((t) => t.trim())]
  const shownIndex = Math.min(previewIndex, variants.length - 1)
  const forMembers = draft.who === "members"
  const anyMessage = draft.listens === "any"
  const ready =
    draft.name.trim() &&
    (!forMembers || draft.members.length > 0) &&
    (draft.triggers.length > 0 || (forMembers && !anyMessage)) &&
    (!anyMessage || draft.channelMode === "all" || draft.channelIds.length > 0) &&
    draft.reply.trim() &&
    !tooLong

  const submit = async (event: React.FormEvent) => {
    event.preventDefault()
    if (!ready) return
    setPending(true)
    try {
      const { name, triggers, enabled, members, chance, cooldownMinutes, alternatives } = draft
      const { repliesBeforeRest, aiAdapts, channelMode, channelIds } = draft
      await save({
        guildId,
        replyId: reply?._id,
        name,
        triggers,
        reply: draft.reply,
        alternatives,
        enabled,
        // The server drops the settings a reply no longer uses.
        members: forMembers ? members : [],
        ...(forMembers || anyMessage ? { chance, cooldownMinutes } : {}),
        ...(anyMessage ? { anyMessage, repliesBeforeRest, aiAdapts, channelMode, channelIds } : {}),
      })
      track(reply ? "saved_reply_edited" : "saved_reply_created", {
        triggers: triggers.length,
        any_message: anyMessage,
      })
      toast.add({ title: reply ? "Saved" : "Reply added", type: "success" })
      setOpen(false)
    } catch (error) {
      toast.add({ title: "Couldn't save", description: errorMessage(error), type: "error" })
    } finally {
      setPending(false)
    }
  }

  const id = reply?._id ?? "new"
  return (
    <Dialog open={open} onOpenChange={setOpen}>
      {trigger && <DialogTrigger render={trigger} />}
      <DialogContent className="sm:max-w-4xl">
        <form onSubmit={submit} className="flex flex-col gap-6">
          <DialogHeader>
            <DialogTitle>{reply ? `Edit ${reply.name}` : "New reply"}</DialogTitle>
            <DialogDescription>
              {anyMessage
                ? `Otto sends this when ${forMembers ? "a chosen member's message" : "any message"} includes one of its phrases, as whole words.`
                : forMembers
                  ? "Otto sends this when a chosen member @mentions it, anywhere in a message. Commands, like a reminder, still come first."
                  : "Otto sends this when an @Otto message includes one of its phrases, as whole words."}
            </DialogDescription>
          </DialogHeader>
          <div className="grid gap-6 md:grid-cols-2">
            <FieldGroup>
              <Field>
                <FieldLabel htmlFor={`reply-name-${id}`}>Name</FieldLabel>
                <Input
                  id={`reply-name-${id}`}
                  value={draft.name}
                  maxLength={REPLY_LIMITS.name}
                  placeholder="Artist role"
                  onChange={(e) => setDraft({ ...draft, name: e.target.value })}
                />
                <FieldDescription>Members don&apos;t see this.</FieldDescription>
              </Field>
              <Field>
                <FieldTitle id={`reply-listens-${id}`}>Which messages</FieldTitle>
                <SegmentedControl
                  aria-labelledby={`reply-listens-${id}`}
                  value={draft.listens}
                  onValueChange={(listens) => setDraft(listenTo(draft, listens))}
                  options={LISTENS_OPTIONS}
                />
              </Field>
              <Field>
                <FieldTitle id={`reply-who-${id}`}>Who it answers</FieldTitle>
                <SegmentedControl
                  aria-labelledby={`reply-who-${id}`}
                  value={draft.who}
                  onValueChange={(who) => setDraft({ ...draft, who })}
                  options={WHO_OPTIONS}
                />
              </Field>
              {forMembers && (
                <Field>
                  <FieldLabel htmlFor={`reply-members-${id}`}>Members</FieldLabel>
                  <MemberPicker
                    id={`reply-members-${id}`}
                    value={draft.members}
                    max={MEMBER_REPLY.members}
                    onChange={(members) => setDraft({ ...draft, members })}
                  />
                </Field>
              )}
              {/* These sit together, under the members, so they're in view without scrolling. */}
              {(forMembers || anyMessage) && <PaceFields id={id} draft={draft} onChange={setDraft} />}
              {anyMessage && (
                <ChannelFilterField
                  label="Where"
                  mode={draft.channelMode}
                  ids={draft.channelIds}
                  onChange={(channelMode, channelIds) => setDraft({ ...draft, channelMode, channelIds })}
                />
              )}
              <Field>
                <div className="flex items-center justify-between gap-2">
                  <FieldLabel htmlFor={`reply-phrases-${id}`}>Listen for</FieldLabel>
                  <div className="flex items-center gap-2">
                    <span className="text-xs text-muted-foreground tabular-nums">
                      {draft.triggers.length} of {REPLY_LIMITS.triggers}
                    </span>
                    <SuggestPhrases
                      draft={draft}
                      onSuggested={(phrases) =>
                        setDraft((d) => ({
                          ...d,
                          triggers: [...d.triggers, ...phrases].slice(0, REPLY_LIMITS.triggers),
                        }))
                      }
                    />
                  </div>
                </div>
                <PhraseInput
                  id={`reply-phrases-${id}`}
                  value={draft.triggers}
                  onChange={(triggers) => setDraft({ ...draft, triggers })}
                  max={REPLY_LIMITS.triggers}
                  maxLength={REPLY_LIMITS.trigger}
                  sameAs={normalizeForMatch}
                  placeholder={anyMessage ? "good bot" : forMembers ? "Anything they say" : "artist role"}
                />
                <FieldDescription>
                  {forMembers && !anyMessage
                    ? "Leave it empty to reply to anything they say to Otto."
                    : "Capitals and punctuation don't matter. Paste a list to add many."}
                </FieldDescription>
              </Field>
              <ReplyTextField
                id={`reply-text-${id}`}
                label={variants.length > 1 || draft.alternatives.length > 0 ? "Reply 1" : "Reply"}
                value={draft.reply}
                onChange={(text) => setDraft((d) => ({ ...d, reply: text }))}
                hint="Discord formatting works, like **bold** and links."
              />
              {draft.alternatives.map((text, i) => (
                <ReplyTextField
                  key={i}
                  id={`reply-text-${id}-${i + 2}`}
                  label={`Reply ${i + 2}`}
                  value={text}
                  onChange={(next) =>
                    setDraft((d) => ({ ...d, alternatives: d.alternatives.map((t, j) => (j === i ? next : t)) }))
                  }
                  onRemove={() => setDraft((d) => ({ ...d, alternatives: d.alternatives.filter((_, j) => j !== i) }))}
                />
              ))}
              <Field>
                <div className="flex flex-wrap items-center gap-2">
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    disabled={1 + draft.alternatives.length >= REPLY_LIMITS.variants}
                    onClick={() => setDraft((d) => ({ ...d, alternatives: [...d.alternatives, ""] }))}
                  >
                    <Icon icon={Add01Icon} data-icon="inline-start" />
                    Add another reply
                  </Button>
                  <SuggestVariations
                    draft={draft}
                    onSuggested={(replies) =>
                      setDraft((d) => ({
                        ...d,
                        alternatives: [...d.alternatives.filter((t) => t.trim()), ...replies].slice(
                          0,
                          REPLY_LIMITS.variants - 1
                        ),
                      }))
                    }
                  />
                  <span className="ms-auto text-xs text-muted-foreground tabular-nums">
                    {1 + draft.alternatives.length} of {REPLY_LIMITS.variants}
                  </span>
                </div>
                <FieldDescription>
                  With several, Otto picks one at random, never the same one twice in a row.
                </FieldDescription>
              </Field>
              {anyMessage && (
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
                    onCheckedChange={(aiAdapts) => setDraft({ ...draft, aiAdapts })}
                  />
                </Field>
              )}
              <Field orientation="horizontal">
                <FieldContent>
                  <FieldLabel htmlFor={`reply-on-${id}`}>On</FieldLabel>
                </FieldContent>
                <Switch
                  id={`reply-on-${id}`}
                  checked={draft.enabled}
                  onCheckedChange={(enabled) => setDraft({ ...draft, enabled })}
                />
              </Field>
            </FieldGroup>
            <Field className="self-start">
              <div className="flex items-center justify-between gap-2">
                <FieldTitle>Preview</FieldTitle>
                {variants.length > 1 && (
                  <Button
                    type="button"
                    variant="ghost"
                    size="xs"
                    onClick={() => setPreviewIndex(pickVariant(variants.length, shownIndex))}
                  >
                    <Icon icon={ShuffleIcon} data-icon="inline-start" />
                    Shuffle
                  </Button>
                )}
              </div>
              <DiscordReplyPreview
                asker={(forMembers && draft.members[0]?.name) || "Sam"}
                mentionsOtto={!anyMessage}
                question={draft.triggers[0] ?? (anyMessage ? "a message" : forMembers ? "hey" : "a question")}
                reply={variants[shownIndex]}
                channelNames={channelNames}
              />
            </Field>
          </div>
          <DialogFooter>
            <Button type="submit" disabled={pending || !ready}>
              {pending && <Spinner data-icon="inline-start" />}
              {reply ? "Save" : "Add reply"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}

function RemoveReply({
  reply,
  open,
  onOpenChange,
}: {
  reply: Reply
  open: boolean
  onOpenChange: (open: boolean) => void
}) {
  const { guildId } = useGuild()
  const remove = useMutation(api.replies.remove)
  return (
    <AlertDialog open={open} onOpenChange={onOpenChange}>
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>Delete {reply.name}?</AlertDialogTitle>
          <AlertDialogDescription>
            Otto stops sending it, and its text is gone for good. Replies it already sent stay in Discord.
          </AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel>Cancel</AlertDialogCancel>
          <AlertDialogAction
            variant="destructive"
            onClick={async () => {
              try {
                await remove({ guildId, replyId: reply._id })
                track("saved_reply_deleted")
                toast.add({ title: `Deleted ${reply.name}`, type: "success" })
              } catch (error) {
                toast.add({ title: "Couldn't delete", description: errorMessage(error), type: "error" })
              }
            }}
          >
            Delete
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  )
}
