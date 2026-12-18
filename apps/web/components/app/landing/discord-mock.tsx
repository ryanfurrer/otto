import type * as React from "react"
import Image from "next/image"

import { UserAvatar } from "@/components/app/guild-avatar"
import { cn } from "@/lib/utils"

/** The real logo, even in `next dev` (where BRAND.logo is the test bot's). */
const LOGO = "/otto-logo.png"

/**
 * A Discord channel, drawn in the dashboard's own colors, like the saved
 * reply preview. The home page's examples go in here.
 */
export function MockChannel({
  name,
  className,
  children,
}: {
  name: string
  className?: string
  children: React.ReactNode
}) {
  return (
    <div className={cn("flex flex-col border bg-muted/40 text-sm", className)}>
      <div className="flex items-center gap-1.5 border-b px-4 py-2.5 font-medium">
        <span aria-hidden className="text-muted-foreground">
          #
        </span>
        {name}
      </div>
      <div className="flex flex-col gap-4 p-4">{children}</div>
    </div>
  )
}

/** One message: Otto's (with its APP tag) or a member's. */
export function MockMessage({
  author,
  time,
  replyTo,
  children,
}: {
  /** "Otto", or a member's name. */
  author: string
  time: string
  /** A message this one replies to, shown above it like Discord does. */
  replyTo?: { author: string; text: string }
  children: React.ReactNode
}) {
  const otto = author === "Otto"
  return (
    <div className="flex flex-col gap-1">
      {replyTo && (
        <div className="flex min-w-0 items-center gap-1.5 ps-5 text-xs text-muted-foreground">
          <span aria-hidden className="h-2.5 w-6 shrink-0 self-end border-s-2 border-t-2 border-foreground/20" />
          <span className="shrink-0 font-medium text-foreground/80">{replyTo.author}</span>
          <span className="truncate">{replyTo.text}</span>
        </div>
      )}
      <div className="flex gap-3">
        {otto ? (
          <Image src={LOGO} alt="" width={40} height={40} className="size-10 shrink-0 rounded-full" />
        ) : (
          <UserAvatar name={author} className="size-10 shrink-0" />
        )}
        <div className="flex min-w-0 flex-1 flex-col gap-1">
          <div className="flex items-center gap-1.5">
            <span className="font-medium">{author}</span>
            {otto && (
              <span className="rounded-sm bg-[#5865f2] px-1 text-[10px] leading-4 font-semibold text-white">APP</span>
            )}
            <span className="text-xs text-muted-foreground">{time}</span>
          </div>
          <div className="flex flex-col gap-2 break-words">{children}</div>
        </div>
      </div>
    </div>
  )
}

/** A Discord embed: a box with a colored edge, a title and its content. */
export function MockEmbed({
  eyebrow,
  title,
  accent = "#5865f2",
  children,
}: {
  /** Small text above the title, like a leaderboard's period. */
  eyebrow?: React.ReactNode
  title?: React.ReactNode
  accent?: string
  children: React.ReactNode
}) {
  return (
    <div
      className="flex max-w-md flex-col gap-2 border-s-4 bg-background p-3"
      style={{ borderInlineStartColor: accent }}
    >
      {eyebrow && <div className="text-xs font-medium">{eyebrow}</div>}
      {title && <div className="font-semibold">{title}</div>}
      <div className="flex flex-col gap-1.5 text-muted-foreground">{children}</div>
    </div>
  )
}

/** A mention, like @Live Crew or #general. */
export function Mention({ children }: { children: React.ReactNode }) {
  return (
    <span className="rounded-sm bg-[#5865f2]/15 px-0.5 font-medium text-[#4752c4] dark:bg-[#5865f2]/30 dark:text-[#c9cdfb]">
      {children}
    </span>
  )
}
