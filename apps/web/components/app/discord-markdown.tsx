"use client"

import * as React from "react"

import { EmojiGlyph, twemojiUrl } from "@/components/app/emoji"
import { type Block, type Inline, type TimestampStyle, isJumboEmoji, parseMessage } from "@/lib/discord-markdown"
import { fullTime, timeAgo } from "@/lib/time"
import { cn } from "@/lib/utils"

type Named = { id: string; name: string }

/** Names for what a message mentions, as they were when it was saved. */
export type MentionNames = {
  users: Named[]
  channels: Named[]
  roles: (Named & { color?: string })[]
}

type Names = {
  users: Map<string, string>
  channels: Map<string, string>
  roles: Map<string, { name: string; color?: string }>
}

/** A mention: tinted like Discord's, so it reads as a name and not as text. */
const MENTION = "rounded-sm bg-info/10 px-0.5 font-medium text-info dark:bg-info/20"

/** Inline code. */
const CODE = "rounded-sm bg-muted px-1 py-px font-mono text-[0.85em]"

/** A timestamp, on a gray chip like in Discord. */
const TIME = "rounded-sm bg-muted px-1 py-px"

const TIMESTAMP_FORMATS: Record<Exclude<TimestampStyle, "R">, Intl.DateTimeFormatOptions> = {
  t: { timeStyle: "short" },
  T: { timeStyle: "medium" },
  d: { dateStyle: "short" },
  D: { dateStyle: "long" },
  f: { dateStyle: "long", timeStyle: "short" },
  F: { dateStyle: "full", timeStyle: "short" },
}

/**
 * A Discord message's text, drawn the way Discord shows it: formatting,
 * quotes, code, lists, links, mentions by name, emoji as images and
 * timestamps in your own timezone. A message of only a few emoji shows them
 * big, like Discord does.
 */
export function DiscordMarkdown({
  text,
  mentions,
  className,
}: {
  text: string
  mentions: MentionNames
  className?: string
}) {
  const blocks = React.useMemo(() => parseMessage(text), [text])
  const names = React.useMemo<Names>(
    () => ({
      users: new Map(mentions.users.map((u) => [u.id, u.name])),
      channels: new Map(mentions.channels.map((c) => [c.id, c.name])),
      roles: new Map(mentions.roles.map((r) => [r.id, { name: r.name, color: r.color }])),
    }),
    [mentions]
  )
  const jumbo = isJumboEmoji(blocks)

  return (
    <div
      data-jumbo={jumbo || undefined}
      className={cn("group/markdown flex min-w-0 flex-col gap-1 text-sm break-words", className)}
    >
      {blocks.map((block, i) => (
        <BlockNode key={i} block={block} names={names} />
      ))}
    </div>
  )
}

function BlockNode({ block, names }: { block: Block; names: Names }) {
  switch (block.type) {
    case "paragraph":
      return (
        <p className="whitespace-pre-wrap">
          <Inlines nodes={block.children} names={names} />
        </p>
      )
    case "heading":
      return (
        <p
          className={cn(
            "mt-1 font-semibold first:mt-0",
            block.level === 1 ? "text-xl" : block.level === 2 ? "text-lg" : "text-base"
          )}
        >
          <Inlines nodes={block.children} names={names} />
        </p>
      )
    case "subtext":
      return (
        <p className="text-xs text-muted-foreground">
          <Inlines nodes={block.children} names={names} />
        </p>
      )
    case "list": {
      const List = block.ordered ? "ol" : "ul"
      return (
        <List
          start={block.ordered && block.start !== 1 ? block.start : undefined}
          className={cn("flex flex-col gap-0.5 ps-5", block.ordered ? "list-decimal" : "list-disc")}
        >
          {block.items.map((item, i) => (
            <li key={i}>
              <Inlines nodes={item} names={names} />
            </li>
          ))}
        </List>
      )
    }
    case "quote":
      return (
        <blockquote className="flex flex-col gap-1 border-s-4 border-border ps-3">
          {block.children.map((child, i) => (
            <BlockNode key={i} block={child} names={names} />
          ))}
        </blockquote>
      )
    case "codeBlock":
      return (
        <pre className="overflow-x-auto border bg-muted/50 p-3 font-mono text-xs leading-relaxed">
          <code>{block.text}</code>
        </pre>
      )
  }
}

function Inlines({ nodes, names }: { nodes: Inline[]; names: Names }) {
  return nodes.map((node, i) => <InlineNode key={i} node={node} names={names} />)
}

function InlineNode({ node, names }: { node: Inline; names: Names }) {
  switch (node.type) {
    case "text":
      return node.text
    case "emoji":
      return <InlineEmoji alt={node.text} display={node.text} />
    case "customEmoji":
      return (
        <InlineEmoji
          alt={`:${node.name}:`}
          display={`:${node.name}:`}
          imageUrl={`https://cdn.discordapp.com/emojis/${node.id}.${node.animated ? "gif" : "webp"}?size=96`}
        />
      )
    case "strong":
      return (
        <strong className="font-semibold">
          <Inlines nodes={node.children} names={names} />
        </strong>
      )
    case "em":
      return (
        <em>
          <Inlines nodes={node.children} names={names} />
        </em>
      )
    case "underline":
      return (
        <u className="underline-offset-2">
          <Inlines nodes={node.children} names={names} />
        </u>
      )
    case "strike":
      return (
        <s>
          <Inlines nodes={node.children} names={names} />
        </s>
      )
    case "spoiler":
      return (
        <Spoiler>
          <Inlines nodes={node.children} names={names} />
        </Spoiler>
      )
    case "code":
      return <code className={CODE}>{node.text}</code>
    case "link":
      return (
        <a
          href={node.url}
          target="_blank"
          rel="noreferrer noopener"
          title={node.url}
          className="text-info underline-offset-2 hover:underline"
        >
          <Inlines nodes={node.children} names={names} />
        </a>
      )
    case "user":
      return <span className={MENTION}>@{names.users.get(node.id) ?? "unknown-user"}</span>
    case "channel":
      return <span className={MENTION}>#{names.channels.get(node.id) ?? "unknown"}</span>
    case "role": {
      const role = names.roles.get(node.id)
      if (!role?.color) return <span className={MENTION}>@{role?.name ?? "unknown-role"}</span>
      // A colored role is tinted with its own color, like in Discord.
      return (
        <span
          className="rounded-sm px-0.5 font-medium"
          style={{ color: role.color, backgroundColor: `color-mix(in oklab, ${role.color} 15%, transparent)` }}
        >
          @{role.name}
        </span>
      )
    }
    case "everyone":
      return <span className={MENTION}>{node.text}</span>
    case "command":
      return <span className={MENTION}>/{node.name}</span>
    case "timestamp":
      return <Timestamp at={node.at} style={node.style} />
  }
}

/**
 * An emoji in a line of text, as an image (Twemoji or the server's own), the
 * height of a line. In a message of only emoji it's drawn big.
 */
function InlineEmoji({ display, alt, imageUrl }: { display: string; alt: string; imageUrl?: string }) {
  return (
    <span className="inline-block align-[-0.3em]" title={alt}>
      <EmojiGlyph
        display={display}
        imageUrl={imageUrl ?? twemojiUrl(display)}
        className="size-[1.375em] group-data-jumbo/markdown:size-12"
      />
    </span>
  )
}

/** Hidden until clicked, like Discord's spoilers. */
function Spoiler({ children }: { children: React.ReactNode }) {
  const [shown, setShown] = React.useState(false)
  if (shown) return <span className="rounded-sm bg-muted px-0.5">{children}</span>
  return (
    <span
      role="button"
      tabIndex={0}
      aria-label="Spoiler, select to show"
      onClick={() => setShown(true)}
      onKeyDown={(event) => {
        if (event.key === "Enter" || event.key === " ") {
          event.preventDefault()
          setShown(true)
        }
      }}
      className="cursor-pointer rounded-sm bg-muted-foreground px-0.5 text-transparent select-none hover:bg-muted-foreground/80 focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none [&_*]:invisible"
    >
      {children}
    </span>
  )
}

const relative = new Intl.RelativeTimeFormat(undefined, { numeric: "auto" })

/** Like `timeAgo`, but counts months and years too, as Discord does for far-off times. */
function relativeTime(at: number) {
  const days = (at - Date.now()) / 86_400_000
  if (Math.abs(days) >= 365) return relative.format(Math.round(days / 365), "year")
  if (Math.abs(days) >= 30) return relative.format(Math.round(days / 30), "month")
  return timeAgo(at)
}

/** A `<t:…>` timestamp, in your own timezone and format. Hover for the full time. */
function Timestamp({ at, style }: { at: number; style: TimestampStyle }) {
  const date = new Date(at)
  if (Number.isNaN(date.getTime())) return null
  const text =
    style === "R" ? relativeTime(at) : new Intl.DateTimeFormat(undefined, TIMESTAMP_FORMATS[style]).format(date)
  return (
    <time dateTime={date.toISOString()} title={fullTime.format(date)} className={TIME}>
      {text}
    </time>
  )
}
