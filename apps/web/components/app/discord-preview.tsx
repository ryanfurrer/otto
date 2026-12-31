"use client"

import * as React from "react"
import Image from "next/image"

import { EmojiGlyph } from "@/components/app/emoji"
import { cn } from "@/lib/utils"

/**
 * The bits of Discord's markdown that FAQ answers use: **bold**, *italic*,
 * __underline__, ~~strike~~, `code`, [links](https://…), bare links,
 * #channels, and emoji. Close enough for a preview; Discord draws the real one.
 */
const TOKEN =
  /(\*\*[^*]+\*\*|__[^_]+__|~~[^~]+~~|\*[^*\s][^*]*\*|_[^_\s][^_]*_|`[^`]+`|\[[^\]]+\]\(https?:\/\/[^)\s]+\)|https?:\/\/[^\s<]+|<a?:\w+:\d+>|(?:^|(?<=[\s(]))#[a-z0-9_-]+|\p{Extended_Pictographic}(?:\u{FE0F}|\u{200D}\p{Extended_Pictographic}|\p{Emoji_Modifier})*)/gu

const MENTION = "rounded-sm bg-[#5865f2]/15 px-0.5 font-medium text-[#4752c4] dark:bg-[#5865f2]/30 dark:text-[#c9cdfb]"
const LINK = "text-[#006ce7] hover:underline dark:text-[#00a8fc]"

function render(text: string, channelExists: (name: string) => boolean): React.ReactNode[] {
  const out: React.ReactNode[] = []
  let last = 0
  for (const match of text.matchAll(TOKEN)) {
    const token = match[0]
    const at = match.index ?? 0
    if (at > last) out.push(text.slice(last, at))
    last = at + token.length
    const key = `${at}`
    const inner = (from: number, to: number) => render(token.slice(from, token.length - to), channelExists)

    if (token.startsWith("**")) out.push(<strong key={key}>{inner(2, 2)}</strong>)
    else if (token.startsWith("__")) out.push(<u key={key}>{inner(2, 2)}</u>)
    else if (token.startsWith("~~")) out.push(<s key={key}>{inner(2, 2)}</s>)
    else if (token.startsWith("*") || token.startsWith("_")) out.push(<em key={key}>{inner(1, 1)}</em>)
    else if (token.startsWith("`")) {
      out.push(
        <code key={key} className="rounded-sm bg-foreground/10 px-1 font-mono text-[0.85em]">
          {token.slice(1, -1)}
        </code>
      )
    } else if (token.startsWith("[")) {
      const [, label, href] = /^\[([^\]]+)\]\((.+)\)$/.exec(token) ?? []
      out.push(
        <a key={key} href={href} target="_blank" rel="noreferrer" className={LINK}>
          {render(label ?? token, channelExists)}
        </a>
      )
    } else if (token.startsWith("http")) {
      out.push(
        <a key={key} href={token} target="_blank" rel="noreferrer" className={LINK}>
          {token}
        </a>
      )
    } else if (token.startsWith("<")) {
      const [, animated, name, id] = /^<(a?):(\w+):(\d+)>$/.exec(token) ?? []
      out.push(
        <EmojiGlyph
          key={key}
          display={`:${name}:`}
          imageUrl={`https://cdn.discordapp.com/emojis/${id}.${animated ? "gif" : "webp"}?size=48`}
          className="inline-block size-[1.375em] align-[-0.3em]"
        />
      )
    } else if (token.startsWith("#")) {
      const name = token.slice(1)
      out.push(
        channelExists(name) ? (
          <span key={key} className={MENTION}>
            #{name}
          </span>
        ) : (
          token
        )
      )
    } else {
      out.push(<EmojiGlyph key={key} display={token} className="inline-block size-[1.375em] align-[-0.3em]" />)
    }
  }
  if (last < text.length) out.push(text.slice(last))
  return out
}

export function DiscordText({ text, channelNames }: { text: string; channelNames: string[] }) {
  const names = React.useMemo(() => new Set(channelNames), [channelNames])
  return render(text, (name) => names.has(name))
}

/**
 * How Otto's reply to an "@Otto …" question looks in Discord, in the
 * dashboard's own colors. `#channel` turns into a channel link when the
 * server has that channel, the same as the bot does.
 */
export function DiscordReplyPreview({
  asker,
  question,
  mentionsOtto = true,
  reply,
  channelNames,
  time,
  className,
}: {
  asker: string
  question: string
  /** False when the message being answered wasn't to Otto. */
  mentionsOtto?: boolean
  reply: string
  /** The server's channel names, without "#". */
  channelNames: string[]
  time?: string
  className?: string
}) {
  const names = React.useMemo(() => new Set(channelNames), [channelNames])
  const now = React.useMemo(() => new Date().toLocaleTimeString(undefined, { hour: "numeric", minute: "2-digit" }), [])
  return (
    <div className={cn("flex flex-col gap-1 bg-muted/60 p-4 text-sm", className)}>
      <div className="flex min-w-0 items-center gap-1.5 ps-5 text-xs text-muted-foreground">
        <span aria-hidden className="h-2.5 w-6 shrink-0 self-end border-s-2 border-t-2 border-foreground/20" />
        <span className="shrink-0 font-medium text-foreground/80">{asker}</span>
        <span className="truncate">
          {mentionsOtto && "@Otto "}
          {question}
        </span>
      </div>
      <div className="flex gap-3">
        <Image src="/otto-logo.png" alt="" width={40} height={40} className="size-10 shrink-0 rounded-full" />
        <div className="flex min-w-0 flex-col gap-0.5">
          <div className="flex items-center gap-1.5">
            <span className="font-medium">Otto</span>
            <span className="rounded-sm bg-[#5865f2] px-1 text-[10px] leading-4 font-semibold text-white">APP</span>
            <span className="text-xs text-muted-foreground">Today at {time ?? now}</span>
          </div>
          <div className="break-words whitespace-pre-wrap">
            {reply.trim() ? (
              render(reply, (name) => names.has(name))
            ) : (
              <span className="text-muted-foreground">Your reply shows here.</span>
            )}
          </div>
        </div>
      </div>
    </div>
  )
}
