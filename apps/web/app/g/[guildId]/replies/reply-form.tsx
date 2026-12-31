"use client"

import * as React from "react"
import Image from "next/image"
import { Add01Icon, ArrowLeft01Icon, ArrowRight01Icon } from "@hugeicons/core-free-icons"
import { REPLY_LIMITS } from "@repo/backend/convex/lib/replies"

import { DisclosureRow } from "@/components/app/disclosure-row"
import { DiscordText } from "@/components/app/discord-preview"
import { EmojiField } from "@/components/app/emoji"
import { useGuild } from "@/components/app/guild-context"
import { Button } from "@/components/ui/button"
import { Icon } from "@/components/ui/icon"
import { insertAtCursor } from "@/lib/insert-at-cursor"
import { cn } from "@/lib/utils"

import type { LayoutProps } from "./reply-dialog"
import {
  AiField,
  ListensField,
  NameField,
  PaceFields,
  PhraseBox,
  PhraseSuggestions,
  VariationSuggestions,
  WhereField,
  WhoFields,
  WRAPPING_BUTTON,
} from "./reply-fields"
import {
  autoName,
  hasPace,
  listensSummary,
  missingChannels,
  missingMembers,
  paceSummary,
  whereSummary,
  whoSummary,
} from "./reply-summary"

/** The conversation, typed where it happens, then a line per setting that says what it's set to. */
export function ReplyForm({ aiReady, ...field }: LayoutProps) {
  const { channelName } = useGuild()
  const { id, draft, onChange } = field
  const anyMessage = draft.listens === "any"
  const hearsAnything = draft.who === "members" && !anyMessage && draft.triggers.length === 0
  const asker = (draft.who === "members" && draft.members[0]?.name) || "Sam"
  return (
    <div className="flex flex-col gap-6">
      <div className="@container bg-muted/60">
        <div className="flex flex-col gap-6 p-2 @[14rem]:p-4">
          <Turn
            avatar={
              <span className="flex size-8 shrink-0 items-center justify-center rounded-full bg-secondary font-medium sm:size-10">
                {asker.charAt(0)}
              </span>
            }
            name={<span className="font-medium">{asker}</span>}
            action={<PhraseSuggestions draft={draft} onChange={onChange} />}
          >
            <label htmlFor={`reply-phrases-${id}`} className="text-sm text-muted-foreground">
              {hearsAnything
                ? "Says anything to @Otto"
                : anyMessage
                  ? "Says any of these"
                  : "Says any of these to @Otto"}
            </label>
            <PhraseBox {...field} />
          </Turn>
          <OttoTurn {...field} />
        </div>
      </div>
      <div className="flex flex-col">
        <DisclosureRow
          label="Answers"
          value={`${whoSummary(draft)}, in ${listensSummary(draft)}`}
          problem={missingMembers(draft)}
        >
          <WhoFields {...field} />
          <ListensField {...field} />
        </DisclosureRow>
        {hasPace(draft) && (
          <DisclosureRow label="Timing" value={paceSummary(draft)}>
            <PaceFields {...field} />
          </DisclosureRow>
        )}
        {anyMessage && (
          <DisclosureRow label="Where" value={whereSummary(draft, channelName)} problem={missingChannels(draft)}>
            <WhereField draft={draft} onChange={onChange} />
          </DisclosureRow>
        )}
        {anyMessage && (
          <DisclosureRow label="AI" value={draft.aiAdapts && aiReady ? "Adapts the reply to the chat" : "Off"}>
            <AiField {...field} aiReady={aiReady} />
          </DisclosureRow>
        )}
        <DisclosureRow label="Name" value={draft.name.trim() || autoName(draft) || "Uses the first phrase"}>
          <NameField {...field} placeholder={autoName(draft) || "Artist role"} />
        </DisclosureRow>
      </div>
    </div>
  )
}

function Turn({
  avatar,
  name,
  action,
  children,
}: {
  avatar: React.ReactNode
  name: React.ReactNode
  action: React.ReactNode
  children: React.ReactNode
}) {
  return (
    <div className="grid grid-cols-[auto_minmax(0,1fr)] items-center gap-x-3 gap-y-2 @[14rem]:grid-cols-[auto_minmax(0,1fr)_auto] @2xs:items-start">
      <div className="@2xs:row-span-2">{avatar}</div>
      <div className="flex min-h-6 items-center gap-1.5">{name}</div>
      <div className="col-span-2 flex min-h-6 items-center @[14rem]:col-span-1">{action}</div>
      <div className="col-span-2 flex min-w-0 flex-col gap-2 @[14rem]:col-span-3 @2xs:col-span-2 @2xs:col-start-2">
        {children}
      </div>
    </div>
  )
}

/** Otto's side: one variation at a time, typed in place and drawn the way Discord shows it once you leave it. */
function OttoTurn({ id, draft, onChange }: Omit<LayoutProps, "aiReady">) {
  const { resources } = useGuild()
  const channelNames = React.useMemo(() => resources?.allChannels.map((c) => c.name) ?? [], [resources])
  const [picked, setPicked] = React.useState(0)
  const [writing, setWriting] = React.useState(false)
  const box = React.useRef<HTMLTextAreaElement>(null)
  const texts = [draft.reply, ...draft.alternatives]
  const index = Math.min(picked, texts.length - 1)
  const text = texts[index]
  const tooLong = text.length > REPLY_LIMITS.reply

  const caret = React.useRef<number | null>(null)
  React.useLayoutEffect(() => {
    if (caret.current === null) return
    box.current?.setSelectionRange(caret.current, caret.current)
    caret.current = null
  }, [text])

  const write = (next: string) =>
    onChange((d) =>
      index === 0
        ? { ...d, reply: next }
        : { ...d, alternatives: d.alternatives.map((t, i) => (i === index - 1 ? next : t)) }
    )
  const add = () => {
    onChange((d) => ({ ...d, alternatives: [...d.alternatives, ""] }))
    setPicked(texts.length)
    box.current?.focus()
  }
  const remove = () => {
    const [reply, ...alternatives] = texts.filter((_, i) => i !== index)
    onChange((d) => ({ ...d, reply, alternatives }))
    setPicked(Math.max(0, index - 1))
  }

  return (
    <Turn
      avatar={
        <Image src="/otto-logo.png" alt="" width={40} height={40} className="size-8 shrink-0 rounded-full sm:size-10" />
      }
      name={
        <>
          <span className="font-medium">Otto</span>
          <span className="rounded-sm bg-[#5865f2] px-1 text-[10px] leading-4 font-semibold text-white">APP</span>
        </>
      }
      action={
        <EmojiField
          compact
          animated
          value=""
          placeholder="Add emoji"
          finalFocus={box}
          onChange={(emoji) => {
            const start = box.current?.selectionStart ?? text.length
            const inserted = insertAtCursor(text, start, box.current?.selectionEnd ?? start, emoji)
            caret.current = inserted.caret
            write(inserted.text)
          }}
        />
      }
    >
      <div className="grid border border-field-border bg-input/50 text-base transition-[border-color,box-shadow] duration-200 *:min-w-0 *:[grid-area:1/1] has-focus-visible:border-ring has-focus-visible:ring-3 has-focus-visible:ring-ring/30 md:text-sm pointer-coarse:text-base">
        <textarea
          ref={box}
          id={`reply-text-${id}`}
          aria-label={texts.length > 1 ? `Reply ${index + 1}` : "Reply"}
          aria-invalid={tooLong}
          value={text}
          placeholder="Post **3 pieces** in #art-showcase, then ask in #mod-help."
          className={cn(
            "field-sizing-content min-h-24 w-full resize-none bg-transparent px-2.5 py-2 break-words outline-none placeholder:text-muted-foreground",
            !writing && text && "text-transparent"
          )}
          onFocus={() => setWriting(true)}
          onBlur={() => setWriting(false)}
          onChange={(e) => write(e.target.value)}
        />
        {!writing && text && (
          <div aria-hidden className="pointer-events-none px-2.5 py-2 break-words whitespace-pre-wrap">
            <DiscordText text={text} channelNames={channelNames} />
          </div>
        )}
      </div>
      {tooLong && (
        <p className="text-sm text-destructive">
          Discord messages can be {REPLY_LIMITS.reply.toLocaleString()} characters at most. This one is{" "}
          {text.length.toLocaleString()}.
        </p>
      )}
      <div className="flex flex-wrap items-center gap-2">
        {texts.length > 1 && (
          <div className="flex min-w-0 flex-wrap items-center gap-1">
            <Button
              type="button"
              variant="ghost"
              size="icon-sm"
              aria-label="Previous reply"
              disabled={index === 0}
              onClick={() => setPicked(index - 1)}
            >
              <Icon icon={ArrowLeft01Icon} />
            </Button>
            <span className="text-sm whitespace-nowrap text-muted-foreground tabular-nums">
              {index + 1} of {texts.length}
            </span>
            <Button
              type="button"
              variant="ghost"
              size="icon-sm"
              aria-label="Next reply"
              disabled={index === texts.length - 1}
              onClick={() => setPicked(index + 1)}
            >
              <Icon icon={ArrowRight01Icon} />
            </Button>
            <Button type="button" variant="ghost" size="sm" aria-label={`Remove reply ${index + 1}`} onClick={remove}>
              Remove
            </Button>
          </div>
        )}
        <Button
          type="button"
          variant="outline"
          size="sm"
          className={cn(WRAPPING_BUTTON, "min-h-7")}
          disabled={texts.length >= REPLY_LIMITS.variants}
          onClick={add}
        >
          <Icon icon={Add01Icon} data-icon="inline-start" />
          Add another reply
        </Button>
        <VariationSuggestions draft={draft} onChange={onChange} />
      </div>
    </Turn>
  )
}
