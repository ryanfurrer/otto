"use client"

import * as React from "react"
import { useAction, useMutation, useQuery } from "convex/react"
import { api } from "@repo/backend/convex/_generated/api"
import type { FunctionReturnType } from "convex/server"
import { matchReply, normalizeForMatch, REPLY_LIMITS } from "@repo/backend/convex/lib/replies"
import { Icon } from "@/components/ui/icon"
import {
  Add01Icon,
  AiMagicIcon,
  Alert02Icon,
  Cancel01Icon,
  Delete02Icon,
  Message01Icon,
  PencilEdit01Icon,
  Tick02Icon,
} from "@hugeicons/core-free-icons"

import { DiscordReplyPreview } from "@/components/app/discord-preview"
import { useGuild } from "@/components/app/guild-context"
import { RowActions } from "@/components/app/row-actions"
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert"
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
import { Button } from "@/components/ui/button"
import { Card, CardDescription, CardHeader, CardTitle, CardContent } from "@/components/ui/card"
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
import { Item, ItemContent, ItemDescription, ItemGroup, ItemMedia, ItemTitle } from "@/components/ui/item"
import { Skeleton } from "@/components/ui/skeleton"
import { Spinner } from "@/components/ui/spinner"
import { Switch } from "@/components/ui/switch"
import { Textarea } from "@/components/ui/textarea"
import { toast } from "@/components/ui/toast"
import { errorMessage } from "@/lib/errors"
import { useControlledOpen } from "@/lib/use-controlled-open"
import { cn } from "@/lib/utils"

type Data = FunctionReturnType<typeof api.replies.list>
type Reply = Data["replies"][number]

export default function SavedRepliesPage() {
  const { guildId } = useGuild()
  const data = useQuery(api.replies.list, { guildId })
  const full = !!data && data.replies.length >= data.max

  const newButton = (
    <ReplyDialog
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
          <p className="max-w-prose text-sm text-muted-foreground">
            When someone @mentions Otto, it checks your saved replies first. Each one listens for a few phrases and
            always gives the same answer, with no AI.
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
                <ReplyRow key={reply._id} reply={reply} />
              ))}
            </ItemGroup>
            <ListLimitFooter count={data.replies.length} max={data.max} things="saved replies" />
          </>
        )}
      </div>

      {data && <AiAnswers data={data} />}
    </div>
  )
}

// ------------------------------------------------------------ try a question

function TryQuestion({ data }: { data: Data }) {
  const [question, setQuestion] = React.useState("")
  const match = question.trim() ? matchReply(question, data.replies) : null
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
        <FieldDescription>Type what a member might ask to see which reply Otto picks.</FieldDescription>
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

function ReplyRow({ reply }: { reply: Reply }) {
  const { guildId } = useGuild()
  const setEnabled = useMutation(api.replies.setEnabled)
  const [editing, setEditing] = React.useState(false)
  const [removing, setRemoving] = React.useState(false)
  const toggle = async (enabled: boolean) => {
    try {
      await setEnabled({ guildId, replyId: reply._id, enabled })
    } catch (error) {
      toast.add({ title: "Couldn't update", description: errorMessage(error), type: "error" })
    }
  }

  return (
    <Item variant="outline">
      <ItemMedia variant="icon">
        <Icon icon={Message01Icon} />
      </ItemMedia>
      <ItemContent className="min-w-0 gap-2">
        <ItemTitle>
          {reply.name}
          {!reply.enabled && <Badge variant="outline">Off</Badge>}
        </ItemTitle>
        <div className="flex flex-wrap gap-1.5">
          {reply.triggers.map((trigger) => (
            <Badge key={trigger} variant="secondary" className="font-normal">
              {trigger}
            </Badge>
          ))}
        </div>
        <ItemDescription className="line-clamp-1">{plainText(reply.reply)}</ItemDescription>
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
      <ReplyDialog reply={reply} open={editing} onOpenChange={setEditing} />
      <RemoveReply reply={reply} open={removing} onOpenChange={setRemoving} />
    </Item>
  )
}

// ------------------------------------------------------------ editor

/** Phrases as removable chips, with a text box to add more. Enter or comma adds one. */
function PhraseInput({ id, value, onChange }: { id: string; value: string[]; onChange: (phrases: string[]) => void }) {
  const [text, setText] = React.useState("")
  const full = value.length >= REPLY_LIMITS.triggers

  const add = (raw: string) => {
    const phrase = raw.replace(/\s+/g, " ").trim().slice(0, REPLY_LIMITS.trigger)
    if (!phrase || full) return
    const key = normalizeForMatch(phrase)
    if (key && !value.some((p) => normalizeForMatch(p) === key)) onChange([...value, phrase])
    setText("")
  }

  return (
    <div
      className="flex min-h-8 w-full flex-wrap items-center gap-1.5 border border-transparent bg-input/50 px-1.5 py-1.5 transition-[color,box-shadow] duration-200 has-focus-visible:ring-3 has-focus-visible:ring-ring/30 has-[input:focus-visible]:border-ring"
      onClick={(e) => {
        if (e.target === e.currentTarget) e.currentTarget.querySelector("input")?.focus()
      }}
    >
      {value.map((phrase) => (
        <Badge key={phrase} variant="secondary" className="h-6 gap-0.5 pe-0.5 text-sm font-normal">
          {phrase}
          <button
            type="button"
            aria-label={`Remove "${phrase}"`}
            className="inline-flex size-5 cursor-pointer items-center justify-center text-muted-foreground hover:text-foreground"
            onClick={() => onChange(value.filter((p) => p !== phrase))}
          >
            <Icon icon={Cancel01Icon} className="size-3" />
          </button>
        </Badge>
      ))}
      {!full && (
        <input
          id={id}
          value={text}
          maxLength={REPLY_LIMITS.trigger}
          placeholder={value.length ? "Add a phrase" : "artist role"}
          className="h-6 min-w-32 flex-1 bg-transparent px-1 text-base outline-none placeholder:text-muted-foreground md:text-sm"
          onChange={(e) => {
            if (e.target.value.includes(",")) e.target.value.split(",").forEach(add)
            else setText(e.target.value)
          }}
          onKeyDown={(e) => {
            if (e.key === "Enter") {
              e.preventDefault()
              add(text)
            } else if (e.key === "Backspace" && !text && value.length) {
              onChange(value.slice(0, -1))
            }
          }}
          onBlur={() => add(text)}
        />
      )}
    </div>
  )
}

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
          if (phrases.length === 0) toast.add({ title: "No new phrases to suggest", type: "info" })
          onSuggested(phrases)
        } catch (error) {
          toast.add({ title: "Couldn't suggest any", description: errorMessage(error), type: "error" })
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

const BLANK_DRAFT = { name: "", triggers: [] as string[], reply: "", enabled: true }

/** New and Edit for a saved reply: the form, with a Discord preview beside it on wider screens. */
function ReplyDialog({
  reply,
  trigger,
  ...control
}: {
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
        reply ? { name: reply.name, triggers: reply.triggers, reply: reply.reply, enabled: reply.enabled } : BLANK_DRAFT
      )
    }
  }

  const channelNames = React.useMemo(() => resources?.allChannels.map((c) => c.name) ?? [], [resources])
  const tooLong = draft.reply.length > REPLY_LIMITS.reply
  const ready = draft.name.trim() && draft.triggers.length > 0 && draft.reply.trim() && !tooLong

  const submit = async (event: React.FormEvent) => {
    event.preventDefault()
    if (!ready) return
    setPending(true)
    try {
      await save({ guildId, replyId: reply?._id, ...draft })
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
      <DialogContent className="max-h-[calc(100svh-2rem)] overflow-y-auto sm:max-w-4xl">
        <form onSubmit={submit} className="flex flex-col gap-6">
          <DialogHeader>
            <DialogTitle>{reply ? `Edit ${reply.name}` : "New reply"}</DialogTitle>
            <DialogDescription>
              Otto posts the reply when an @Otto message includes one of its phrases.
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
                <FieldDescription>For you. Members only see the reply.</FieldDescription>
              </Field>
              <Field>
                <div className="flex items-center justify-between gap-2">
                  <FieldLabel htmlFor={`reply-phrases-${id}`}>Listen for</FieldLabel>
                  <SuggestPhrases
                    draft={draft}
                    onSuggested={(phrases) =>
                      setDraft((d) => ({ ...d, triggers: [...d.triggers, ...phrases].slice(0, REPLY_LIMITS.triggers) }))
                    }
                  />
                </div>
                <PhraseInput
                  id={`reply-phrases-${id}`}
                  value={draft.triggers}
                  onChange={(triggers) => setDraft({ ...draft, triggers })}
                />
                <FieldDescription>
                  Otto replies when an @Otto message includes one of these. Capitals and punctuation don&apos;t matter.
                </FieldDescription>
              </Field>
              <Field>
                <FieldLabel htmlFor={`reply-text-${id}`}>Reply</FieldLabel>
                <Textarea
                  id={`reply-text-${id}`}
                  value={draft.reply}
                  className="min-h-24"
                  placeholder="Post 3 pieces in #art-showcase, then ask in #mod-help."
                  onChange={(e) => setDraft({ ...draft, reply: e.target.value })}
                  aria-invalid={tooLong}
                />
                <FieldDescription className={cn(tooLong && "text-destructive")}>
                  {tooLong
                    ? `Discord messages can be ${REPLY_LIMITS.reply.toLocaleString()} characters at most. This one is ${draft.reply.length.toLocaleString()}.`
                    : "Discord formatting works, like **bold** and links."}
                </FieldDescription>
              </Field>
              <Field orientation="horizontal">
                <FieldContent>
                  <FieldLabel htmlFor={`reply-on-${id}`}>On</FieldLabel>
                  <FieldDescription>Otto only uses it while it&apos;s on.</FieldDescription>
                </FieldContent>
                <Switch
                  id={`reply-on-${id}`}
                  checked={draft.enabled}
                  onCheckedChange={(enabled) => setDraft({ ...draft, enabled })}
                />
              </Field>
            </FieldGroup>
            <Field className="self-start">
              <FieldTitle>Preview</FieldTitle>
              <DiscordReplyPreview
                asker="Sam"
                question={draft.triggers[0] ?? "a question"}
                reply={draft.reply}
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
            Otto stops answering its phrases. Replies it already sent stay in Discord.
          </AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel>Cancel</AlertDialogCancel>
          <AlertDialogAction
            variant="destructive"
            onClick={async () => {
              try {
                await remove({ guildId, replyId: reply._id })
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

// ------------------------------------------------------------ AI answers

function AiAnswers({ data }: { data: Data }) {
  const { guildId } = useGuild()
  const update = useMutation(api.guilds.updateSettings)
  const save = async (changes: { aiAnswers?: boolean; aiAnswersUseReplies?: boolean }, message: string) => {
    try {
      await update({ guildId, ...changes })
      toast.add({ title: message, type: "success" })
    } catch (error) {
      toast.add({ title: "Couldn't save", description: errorMessage(error), type: "error" })
    }
  }

  return (
    <Card variant="plain">
      <CardHeader>
        <CardTitle>AI answers</CardTitle>
        <CardDescription>For questions none of your saved replies cover.</CardDescription>
      </CardHeader>
      <CardContent>
        {!data.aiAvailable ? (
          <Alert variant="warning">
            <Icon icon={Alert02Icon} />
            <AlertTitle>AI isn&apos;t set up on this bot</AlertTitle>
            <AlertDescription>
              Saved replies still work. Otto shows what it can do when nothing matches.
            </AlertDescription>
          </Alert>
        ) : (
          <FieldGroup>
            <Field orientation="horizontal">
              <FieldContent>
                <FieldLabel htmlFor="ai-answers">Answer with AI</FieldLabel>
                <FieldDescription>
                  When nothing matches, Otto answers with AI. It reads the last 10 messages in the channel, which are
                  sent to Anthropic, Otto&apos;s AI provider. Up to {data.aiPerDay.toLocaleString()} answers a day.
                </FieldDescription>
              </FieldContent>
              <Switch
                id="ai-answers"
                checked={data.aiAnswers}
                onCheckedChange={(on) => void save({ aiAnswers: on }, on ? "AI answers are on" : "AI answers are off")}
              />
            </Field>
            <Field orientation="horizontal" data-disabled={!data.aiAnswers}>
              <FieldContent>
                <FieldLabel htmlFor="ai-answers-replies">Use your saved replies</FieldLabel>
                <FieldDescription>AI answers can use your saved replies as facts about this server.</FieldDescription>
              </FieldContent>
              <Switch
                id="ai-answers-replies"
                checked={data.aiAnswersUseReplies}
                disabled={!data.aiAnswers}
                onCheckedChange={(on) =>
                  void save(
                    { aiAnswersUseReplies: on },
                    on ? "AI answers use your saved replies" : "AI answers don't use your saved replies"
                  )
                }
              />
            </Field>
          </FieldGroup>
        )}
      </CardContent>
    </Card>
  )
}
