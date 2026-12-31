"use client"

import * as React from "react"
import Link from "next/link"
import { useQuery } from "convex/react"
import { api } from "@repo/backend/convex/_generated/api"
import { matchReply, pickVariant, replyVariants } from "@repo/backend/convex/lib/replies"
import { Icon } from "@/components/ui/icon"
import { Add01Icon, Message01Icon, ShuffleIcon, Tick02Icon } from "@hugeicons/core-free-icons"

import { TEXT_LINK } from "@/components/app/links"
import { useGuild } from "@/components/app/guild-context"
import { ListLimitFooter } from "@/components/app/list-limit"
import { EmojiText } from "@/components/app/emoji"
import { Button } from "@/components/ui/button"
import { Empty, EmptyContent, EmptyDescription, EmptyHeader, EmptyMedia, EmptyTitle } from "@/components/ui/empty"
import { Field, FieldDescription, FieldLabel } from "@/components/ui/field"
import { Input } from "@/components/ui/input"
import { ItemGroup } from "@/components/ui/item"
import { Skeleton } from "@/components/ui/skeleton"

import { ReplyDialog } from "./reply-dialog"
import { ReplyRow } from "./reply-row"
import { plainText } from "./reply-summary"
import type { Data } from "./reply-fields"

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
            <Skeleton className="h-20.5" />
            <Skeleton className="h-20.5" />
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
