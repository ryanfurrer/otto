"use client"

import * as React from "react"
import Image from "next/image"
import Link from "next/link"
import { useMutation, useQuery } from "convex/react"
import type { FunctionReturnType } from "convex/server"
import { api } from "@repo/backend/convex/_generated/api"
import type { Id } from "@repo/backend/convex/_generated/dataModel"
import { Alert02Icon, ArrowUp02Icon, CheckmarkCircle02Icon } from "@hugeicons/core-free-icons"

import { DraftCard, useDraftForm, type AgentDraft, type Saved } from "@/components/app/ask-otto/draft"
import { useGuild } from "@/components/app/guild-context"
import { TEXT_LINK } from "@/components/app/links"
import { ListLimitFooter } from "@/components/app/list-limit"
import { PermissionNotice } from "@/components/app/permission-notice"
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert"
import { Bubble, BubbleContent } from "@/components/ui/bubble"
import { Button } from "@/components/ui/button"
import { Empty, EmptyContent, EmptyDescription, EmptyHeader, EmptyMedia, EmptyTitle } from "@/components/ui/empty"
import { Icon } from "@/components/ui/icon"
import { InputGroup, InputGroupAddon, InputGroupButton, InputGroupTextarea } from "@/components/ui/input-group"
import { Message, MessageAvatar, MessageContent } from "@/components/ui/message"
import {
  MessageScroller,
  MessageScrollerButton,
  MessageScrollerContent,
  MessageScrollerItem,
  MessageScrollerProvider,
  MessageScrollerViewport,
} from "@/components/ui/message-scroller"
import { Skeleton } from "@/components/ui/skeleton"
import { Spinner } from "@/components/ui/spinner"
import { Suggestion, Suggestions } from "@/components/ui/suggestion"
import { toast } from "@/components/ui/toast"
import { errorMessage } from "@/lib/errors"
import { BRAND } from "@/lib/site"
import { useMediaQuery } from "@/lib/use-media-query"
import { cn } from "@/lib/utils"

type Conversation = NonNullable<FunctionReturnType<typeof api.agent.get>>
type Usage = FunctionReturnType<typeof api.agent.current>

/** The longest message Otto takes (the backend's limit). */
const MAX_TEXT = 1000

/** At this many conversations left today or fewer, the count shows during a conversation too. */
const LOW_CONVERSATIONS = 3

/** Ideas for a first message, sent as is. */
const STARTERS = ["Count 🙌 reactions as kudos", "Alert when a streamer goes live", "Summarize #general every Friday"]

/**
 * The page fills the window under the top bar, so the thread scrolls and the
 * message box stays at the bottom: the window minus the top bar (3.5rem) and
 * the page's padding (1rem or 1.5rem on each side).
 */
const FILL_WINDOW = "h-[calc(100svh-5.5rem)] md:h-[calc(100svh-6.5rem)] min-h-96"

/** Inside that, below the permissions notice when there is one. */
const FILL = "min-h-0 flex-1"

/**
 * Unlike other admin pages, Ask Otto is centered: it's a chat, and its empty
 * state sits in the middle. The draft layout is wider, so it fills the page.
 */
const COLUMN = "mx-auto w-full max-w-3xl"

const KIND_PAGES: Record<AgentDraft["kind"], [path: string, name: string]> = {
  tracker: ["trackers", "Trackers"],
  alert: ["streams", "Live alerts"],
  summary: ["summaries", "Summaries"],
}

/**
 * Ask Otto: a short chat that ends in a draft tracker, live alert or scheduled
 * summary. On wide screens the draft fills in beside the chat; on narrower ones
 * it's Otto's last message. Either way it's the feature's normal form.
 */
export default function AskOttoPage() {
  return (
    <div className={cn("flex flex-col gap-4", FILL_WINDOW)}>
      <PermissionNotice context="askOtto" className={cn(COLUMN, "shrink-0")} />
      <AskOtto />
    </div>
  )
}

function AskOtto() {
  const { guildId } = useGuild()
  const current = useQuery(api.agent.current, { guildId })
  const wide = useMediaQuery("(min-width: 64rem)")

  // Pick up where they left off once, then follow the conversation on screen,
  // including after it's saved (when it's no longer "current").
  const [conversationId, setConversationId] = React.useState<Id<"agentConversations"> | null | undefined>()
  if (conversationId === undefined && current) setConversationId(current.conversation?._id ?? null)
  const live = useQuery(api.agent.get, conversationId ? { guildId, conversationId } : "skip")
  const conversation =
    live === undefined && current?.conversation?._id === conversationId ? current?.conversation : live

  // Edits to the draft live here, not in the card: the wide and narrow layouts mount the
  // card in different places, so the window crossing `lg` would otherwise reset them.
  const [draftForm, setDraftForm] = useDraftForm(conversation?.draft ?? undefined)
  const [saved, setSaved] = React.useState<Saved | null>(null)
  const [text, setText] = React.useState("")
  const [sending, setSending] = React.useState(false)
  const composer = React.useRef<HTMLTextAreaElement>(null)

  const start = useMutation(api.agent.start)
  const reply = useMutation(api.agent.reply)
  const close = useMutation(api.agent.close)

  if (current === undefined || conversationId === undefined) {
    return <Skeleton className={cn(COLUMN, FILL)} />
  }
  if (!current.available || current.perDay === 0) return <Unavailable off={current.available} />

  const over = !conversation || conversation.status === "saved" || conversation.status === "closed"
  const atLimit = current.perDay != null && current.usedToday >= current.perDay
  const thinking = conversation?.status === "thinking"
  // During a conversation, the day's count shows only once it's running low.
  const lowOnConversations = current.perDay != null && current.perDay - current.usedToday <= LOW_CONVERSATIONS

  const send = async (message: string) => {
    const clean = message.trim()
    if (!clean || sending) return
    setSending(true)
    try {
      if (over) {
        const id = await start({ guildId, text: clean })
        setSaved(null)
        setConversationId(id)
      } else {
        await reply({ guildId, conversationId: conversation._id, text: clean })
      }
      setText("")
    } catch (error) {
      toast.add({ title: "Couldn't send", description: errorMessage(error), type: "error" })
    } finally {
      setSending(false)
    }
  }

  const startOver = () => {
    if (conversation && !over) close({ guildId, conversationId: conversation._id }).catch(() => {})
    setConversationId(null)
    setSaved(null)
    setText("")
  }

  const box = (
    <Composer
      ref={composer}
      value={text}
      onChange={setText}
      onSend={() => void send(text)}
      sending={sending}
      canSend={!thinking && !(over && atLimit)}
      placeholder={over ? "Tell Otto what you'd like to set up" : "Answer Otto, or tell it what to change"}
      onStartOver={over ? undefined : startOver}
    />
  )

  // Nothing started yet (or the last one is done): what Otto can do, and the day's count.
  if (conversationId === null || conversation === null) {
    return (
      <div className={cn("flex flex-col gap-4", COLUMN, FILL)}>
        <Empty className="min-h-0 flex-1">
          <EmptyHeader>
            <EmptyMedia>
              <Image src={BRAND.logo} alt="" width={48} height={48} />
            </EmptyMedia>
            <EmptyTitle>What should Otto set up?</EmptyTitle>
            <EmptyDescription>
              Otto can create trackers, live alerts and scheduled summaries. It asks a few questions, then shows you the
              result to save.
            </EmptyDescription>
          </EmptyHeader>
          <EmptyContent>
            <Suggestions className="flex-wrap justify-center">
              {STARTERS.map((starter) => (
                <Suggestion key={starter} suggestion={starter} disabled={sending || atLimit} onClick={send} />
              ))}
            </Suggestions>
          </EmptyContent>
        </Empty>
        {box}
        <UsageLine usage={current} />
      </div>
    )
  }

  if (conversation === undefined) return <Skeleton className={cn(COLUMN, FILL)} />

  const draft = conversation.draft
  const draftCard = draft && draftForm && (
    <DraftCard
      // A new draft from Otto starts the card over (its form starts over in useDraftForm).
      key={JSON.stringify(draft)}
      conversationId={conversation._id}
      form={draftForm}
      onFormChange={setDraftForm}
      busy={thinking}
      onSaved={setSaved}
      onChangeSomething={() => composer.current?.focus()}
    />
  )
  const done = conversation.status === "saved" && (
    <SavedNotice saved={saved ?? savedFallback(guildId, draft)} onNew={startOver} />
  )

  const thread = (
    <Thread
      conversation={conversation}
      sending={sending}
      onChoose={send}
      // On narrow screens the draft is Otto's last message.
      after={!wide && (conversation.status === "draft" ? draftCard : done)}
    />
  )

  if (!wide) {
    return (
      <div className={cn("flex flex-col gap-4", COLUMN, FILL)}>
        {thread}
        {box}
        {lowOnConversations && <UsageLine usage={current} />}
      </div>
    )
  }

  return (
    <div className={cn("mx-auto grid w-full max-w-6xl grid-cols-2 grid-rows-[minmax(0,1fr)] gap-6", FILL)}>
      <div className="flex min-h-0 flex-col gap-4">
        {thread}
        {box}
        {lowOnConversations && <UsageLine usage={current} />}
      </div>
      <section aria-labelledby="draft-heading" className="flex min-h-0 flex-col gap-3">
        <h2 id="draft-heading" className="trim-y text-sm font-medium text-muted-foreground">
          Draft
        </h2>
        {/* The heading stays put while the draft scrolls. p-1: room for the card's ring and shadow. */}
        <div className="min-h-0 flex-1 scrollbar-thin overflow-y-auto overscroll-contain p-1">
          {conversation.status === "saved"
            ? done
            : (draftCard ?? (
                <Empty className="border border-dashed">
                  <EmptyHeader>
                    <EmptyTitle>No draft yet</EmptyTitle>
                    <EmptyDescription>
                      Otto fills in the form here once it knows enough, so you can see what each answer changes.
                    </EmptyDescription>
                  </EmptyHeader>
                </Empty>
              ))}
        </div>
      </section>
    </div>
  )
}

/** The conversation so far, Otto's choices on its latest question, and whatever comes after (the draft on phones). */
function Thread({
  conversation,
  sending,
  onChoose,
  after,
}: {
  conversation: Conversation
  sending: boolean
  onChoose: (choice: string) => void
  after?: React.ReactNode
}) {
  const { messages, status } = conversation
  const lastOtto = messages.findLastIndex((m) => m.role === "otto")
  const asking = status === "asking"
  const lastUser = messages.findLast((m) => m.role === "user")?.text ?? ""

  return (
    <MessageScrollerProvider autoScroll>
      <MessageScroller className="min-h-0 flex-1">
        <MessageScrollerViewport>
          <MessageScrollerContent className="gap-6 pb-2" aria-busy={status === "thinking"}>
            {messages.map((message, i) => (
              <MessageScrollerItem key={i} messageId={String(i)} scrollAnchor={message.role === "user"}>
                {message.role === "user" ? (
                  <Message align="end">
                    <MessageContent>
                      <Bubble align="end" variant="muted">
                        <BubbleContent>{message.text}</BubbleContent>
                      </Bubble>
                    </MessageContent>
                  </Message>
                ) : (
                  <OttoMessage>
                    <p className="text-pretty">
                      {message.text}
                      {i === lastOtto && asking && !conversation.unsupported && message.choices?.length ? (
                        <span className="ms-2 text-xs text-muted-foreground">
                          Question {conversation.questions} of {conversation.maxQuestions} at most
                        </span>
                      ) : null}
                    </p>
                    {message.choices?.length ? (
                      <Choices
                        choices={message.choices}
                        // Only the latest question takes an answer; earlier ones show what was picked.
                        live={i === lastOtto && asking}
                        picked={messages[i + 1]?.role === "user" ? messages[i + 1].text : undefined}
                        disabled={sending}
                        onChoose={onChoose}
                      />
                    ) : null}
                    {i === lastOtto && conversation.unsupported && asking && <SendAsIdea request={lastUser} />}
                  </OttoMessage>
                )}
              </MessageScrollerItem>
            ))}
            {status === "thinking" && (
              <MessageScrollerItem messageId="thinking">
                <OttoMessage>
                  <p className="shimmer w-fit text-muted-foreground">Otto is thinking</p>
                </OttoMessage>
              </MessageScrollerItem>
            )}
            {status === "failed" && (
              <MessageScrollerItem messageId="failed">
                <Alert variant="destructive">
                  <Icon icon={Alert02Icon} />
                  <AlertTitle>Otto ran into a problem</AlertTitle>
                  <AlertDescription className="text-pretty">
                    {conversation.error ?? "Something went wrong."} Send your message again, or start over.
                  </AlertDescription>
                </Alert>
              </MessageScrollerItem>
            )}
            {/* p-1: items clip what's outside them, like the draft card's ring and shadow. */}
            {after && (
              <MessageScrollerItem messageId="after" className="p-1">
                {after}
              </MessageScrollerItem>
            )}
          </MessageScrollerContent>
        </MessageScrollerViewport>
        <MessageScrollerButton />
      </MessageScroller>
    </MessageScrollerProvider>
  )
}

function OttoMessage({ children }: { children: React.ReactNode }) {
  return (
    <Message>
      <MessageAvatar className="size-8 self-start rounded-none bg-transparent">
        <Image src={BRAND.logo} alt="Otto" width={32} height={32} />
      </MessageAvatar>
      <MessageContent>{children}</MessageContent>
    </Message>
  )
}

/** Otto's suggested answers. Earlier questions keep theirs, with the one picked highlighted. */
function Choices({
  choices,
  live,
  picked,
  disabled,
  onChoose,
}: {
  choices: string[]
  live: boolean
  picked?: string
  disabled: boolean
  onChoose: (choice: string) => void
}) {
  const same = (a: string, b?: string) => !!b && a.trim().toLowerCase() === b.trim().toLowerCase()
  return (
    <Suggestions className="flex-wrap">
      {choices.map((choice) => (
        <Suggestion
          key={choice}
          suggestion={choice}
          variant={!live && same(choice, picked) ? "secondary" : "outline"}
          disabled={!live || disabled}
          onClick={onChoose}
        />
      ))}
    </Suggestions>
  )
}

/** When Otto can't do something: send the request to Otto's team as an idea, in one click. */
function SendAsIdea({ request }: { request: string }) {
  const { guildId } = useGuild()
  const submit = useMutation(api.feedback.submitFromDashboard)
  const [state, setState] = React.useState<"idle" | "sending" | "sent">("idle")
  if (state === "sent") {
    return <p className="text-sm text-muted-foreground">Sent to the people who make Otto. Thanks!</p>
  }
  return (
    <Button
      variant="outline"
      size="sm"
      className="w-fit"
      disabled={state === "sending"}
      onClick={async () => {
        setState("sending")
        try {
          await submit({ kind: "idea", note: `Asked Otto for: ${request}`.slice(0, MAX_TEXT), guildId })
          setState("sent")
        } catch (error) {
          toast.add({ title: "Couldn't send it", description: errorMessage(error), type: "error" })
          setState("idle")
        }
      }}
    >
      {state === "sending" && <Spinner data-icon="inline-start" />}
      Send it as an idea
    </Button>
  )
}

function Composer({
  ref,
  value,
  onChange,
  onSend,
  sending,
  canSend,
  placeholder,
  onStartOver,
}: {
  ref: React.Ref<HTMLTextAreaElement>
  value: string
  onChange: (value: string) => void
  onSend: () => void
  sending: boolean
  canSend: boolean
  placeholder: string
  onStartOver?: () => void
}) {
  const ready = canSend && !sending && value.trim().length > 0
  return (
    <form
      onSubmit={(event) => {
        event.preventDefault()
        if (ready) onSend()
      }}
    >
      <InputGroup>
        <InputGroupTextarea
          ref={ref}
          aria-label="Message to Otto"
          placeholder={placeholder}
          maxLength={MAX_TEXT}
          value={value}
          onChange={(event) => onChange(event.target.value)}
          onKeyDown={(event) => {
            if (event.key === "Enter" && !event.shiftKey && !event.nativeEvent.isComposing) {
              event.preventDefault()
              event.currentTarget.form?.requestSubmit()
            }
          }}
          className="max-h-40 min-h-14"
        />
        <InputGroupAddon align="block-end">
          {onStartOver && (
            <InputGroupButton variant="ghost" className="text-muted-foreground" onClick={onStartOver}>
              Start over
            </InputGroupButton>
          )}
          <InputGroupButton type="submit" variant="default" size="icon-sm" className="ms-auto" disabled={!ready}>
            {sending ? <Spinner /> : <Icon icon={ArrowUp02Icon} />}
            <span className="sr-only">Send</span>
          </InputGroupButton>
        </InputGroupAddon>
      </InputGroup>
    </form>
  )
}

/**
 * "2 of 20 conversations today." The limit is the server's, shared by everyone who manages it.
 * It shows on the start screen, and under the message box once few are left.
 */
function UsageLine({ usage }: { usage: Usage }) {
  return (
    <ListLimitFooter count={usage.usedToday} max={usage.perDay} things="conversations today">
      {usage.nextAt ? `The next one can start ${untilText(usage.nextAt)}.` : "Everyone who manages this server shares them."}
    </ListLimitFooter>
  )
}

/** "in about 3 hours", like the backend's limit message. */
function untilText(at: number) {
  const ms = at - Date.now()
  if (ms < 60 * 60 * 1000) return "in a few minutes"
  const hours = Math.ceil(ms / (60 * 60 * 1000))
  return hours === 1 ? "in about an hour" : `in about ${hours} hours`
}

function SavedNotice({ saved, onNew }: { saved: Saved; onNew: () => void }) {
  return (
    <Alert variant="success">
      <Icon icon={CheckmarkCircle02Icon} />
      <AlertTitle>Saved</AlertTitle>
      <AlertDescription className="flex flex-col items-start gap-3">
        <p className="text-pretty">
          <Link href={saved.href} className={TEXT_LINK}>
            {saved.linkText}
          </Link>
          , or ask Otto for something else.
        </p>
        <Button variant="outline" size="sm" onClick={onNew}>
          New conversation
        </Button>
      </AlertDescription>
    </Alert>
  )
}

/** After a reload, the saved thing's list page. */
function savedFallback(guildId: string, draft: AgentDraft | undefined): Saved {
  const [path, name] = KIND_PAGES[draft?.kind ?? "tracker"]
  return { href: `/g/${guildId}/${path}`, linkText: `See it on ${name}` }
}

/** No AI on this bot, or Ask Otto turned off for this server. */
function Unavailable({ off }: { off: boolean }) {
  const { guildId } = useGuild()
  const link = (path: string, name: string) => (
    <Link href={`/g/${guildId}/${path}`} className={TEXT_LINK}>
      {name}
    </Link>
  )
  return (
    <Empty className={cn("border", COLUMN)}>
      <EmptyHeader>
        <EmptyMedia>
          <Image src={BRAND.logo} alt="" width={48} height={48} />
        </EmptyMedia>
        <EmptyTitle>{off ? "Ask Otto is off for this server" : "Ask Otto isn't available right now"}</EmptyTitle>
        <EmptyDescription>
          You can still set things up yourself on {link("trackers", "Trackers")}, {link("streams", "Live alerts")} and{" "}
          {link("summaries", "Summaries")}.
        </EmptyDescription>
      </EmptyHeader>
    </Empty>
  )
}
