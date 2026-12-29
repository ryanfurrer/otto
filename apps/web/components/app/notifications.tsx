"use client"

import * as React from "react"
import Link from "next/link"
import { useMutation, useQuery } from "convex/react"
import { api } from "@repo/backend/convex/_generated/api"
import type { FunctionReturnType } from "convex/server"
import { MailOpen01Icon, Notification03Icon, Settings02Icon, Tick02Icon } from "@hugeicons/core-free-icons"
import { cn } from "cn"

import { GuildAvatar } from "@/components/app/guild-avatar"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Icon } from "@/components/ui/icon"
import { Item, ItemActions, ItemContent, ItemDescription, ItemMedia, ItemTitle } from "@/components/ui/item"
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover"
import { Skeleton } from "@/components/ui/skeleton"
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip"
import { toast } from "@/components/ui/toast"
import { errorMessage } from "@/lib/errors"
import { shortTime } from "@/lib/time"

export type Notice = FunctionReturnType<typeof api.notifications.recent>[number]

/** Where the list and the DM settings live. */
export const NOTIFICATIONS_PATH = "/account/notifications"
export const NOTIFICATION_SETTINGS_PATH = `${NOTIFICATIONS_PATH}#dms`

export const NOTICES_EMPTY = {
  title: "You're all caught up",
  description:
    "When Otto can't do something on a server you manage, or is removed from a server where you saved messages, it shows here.",
}

/**
 * The bell in the top bar, before the account menu, in every mode. The count is everything unread, from every
 * server, so a problem on a server you manage shows while you're somewhere else. Over 9 it says "9+". The label
 * says the count too, so it isn't color alone.
 */
export function BellButton({ unread, open, ...props }: { unread: number; open?: boolean } & React.ComponentProps<typeof Button>) {
  const label = unread > 0 ? `Notifications, ${unread} unread` : "Notifications"
  return (
    <Button
      variant="ghost"
      size="icon"
      aria-label={label}
      className={cn("relative", open && "bg-muted")}
      {...props}
    >
      <Icon icon={Notification03Icon} />
      {unread > 0 && (
        <span
          aria-hidden
          className="absolute end-0 top-0 flex h-4 min-w-4 items-center justify-center rounded-full bg-primary px-1 text-[10px] leading-none font-semibold text-primary-foreground tabular-nums ring-2 ring-background"
        >
          {unread > 9 ? "9+" : unread}
        </span>
      )}
    </Button>
  )
}

/** The bell and its popover. The count is one small document; the list only loads while the popover is open. */
export function NotificationBell() {
  const unread = useQuery(api.notifications.unreadCount, {}) ?? 0
  const [open, setOpen] = React.useState(false)
  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger render={<BellButton unread={unread} open={open} />} />
      <PopoverContent align="end" className="w-96 max-w-[calc(100vw-2rem)] gap-0 p-0">
        <NotificationPopover unread={unread} onNavigate={() => setOpen(false)} />
      </PopoverContent>
    </Popover>
  )
}

function useMarkAllRead() {
  const markAllRead = useMutation(api.notifications.markAllRead)
  return async () => {
    try {
      await markAllRead({})
    } catch (error) {
      toast.add({ title: "Couldn't mark them read", description: errorMessage(error), type: "error" })
    }
  }
}

function NotificationPopover({ unread, onNavigate }: { unread: number; onNavigate: () => void }) {
  const notices = useQuery(api.notifications.recent, {})
  const markAllRead = useMarkAllRead()
  return (
    <>
      <div className="flex items-center justify-between gap-2 px-4 pt-4 pb-2">
        <h2 className="trim-y text-base font-medium">Notifications</h2>
        {unread > 0 && (
          <Button variant="ghost" size="xs" onClick={() => void markAllRead()}>
            <Icon icon={Tick02Icon} data-icon="inline-start" />
            Mark all read
          </Button>
        )}
      </div>
      {notices === undefined ? (
        <div className="flex flex-col gap-3 px-4 pt-2 pb-4">
          <Skeleton className="h-14" />
          <Skeleton className="h-14" />
        </div>
      ) : notices.length > 0 ? (
        <div className="flex flex-col px-1 pb-1">
          {notices.map((notice) => (
            <NoticeRow key={notice._id} notice={notice} variant="popover" onNavigate={onNavigate} />
          ))}
        </div>
      ) : (
        <NoticesEmpty />
      )}
      <div className="flex items-center justify-between gap-2 border-t px-2 py-2">
        <Button variant="ghost" size="sm" render={<Link href={NOTIFICATIONS_PATH} onClick={onNavigate} />}>
          See all
        </Button>
        <Button
          variant="ghost"
          size="icon-sm"
          aria-label="Notification settings"
          render={<Link href={NOTIFICATION_SETTINGS_PATH} onClick={onNavigate} />}
        >
          <Icon icon={Settings02Icon} />
        </Button>
      </div>
    </>
  )
}

/** The popover when there's nothing. */
export function NoticesEmpty() {
  return (
    <div className="flex flex-col items-center gap-3 px-6 py-10 text-center">
      <span className="flex size-10 items-center justify-center rounded-full bg-muted text-muted-foreground">
        <Icon icon={Notification03Icon} />
      </span>
      <p className="trim-y font-medium">{NOTICES_EMPTY.title}</p>
      <p className="trim-y text-sm text-pretty text-muted-foreground">{NOTICES_EMPTY.description}</p>
    </div>
  )
}

// ------------------------------------------------------------ rows

function UnreadDot({ unread }: { unread: boolean }) {
  if (!unread) return null
  return (
    <span className="flex size-2 shrink-0 rounded-full bg-primary">
      <span className="sr-only">Unread</span>
    </span>
  )
}

/** The server's picture. */
function NoticeMedia({ notice, size }: { notice: Notice; size: "sm" | "default" }) {
  return (
    <GuildAvatar
      name={notice.guildName}
      iconUrl={notice.guildIconUrl ?? undefined}
      className={size === "sm" ? "size-8" : "size-10"}
      fallbackClassName={size === "sm" ? "text-xs" : undefined}
    />
  )
}

/** "Fixed", the server's name and "(3 times)", under the text. */
function NoticeSource({ notice, children }: { notice: Notice; children?: React.ReactNode }) {
  return (
    <span className="flex flex-wrap items-center gap-1.5 text-xs text-muted-foreground">
      {notice.fixed && <Badge variant="success">Fixed</Badge>}
      {children}
      <span>{notice.guildName}</span>
      {notice.count > 1 && <span>({notice.count} times)</span>}
    </span>
  )
}

/** A notification's title is a sentence, so it wraps instead of truncating like a name. */
function NoticeTitle({ notice }: { notice: Notice }) {
  return (
    <ItemTitle className={cn(notice.read && "font-normal text-muted-foreground")}>
      <span className="text-pretty">{notice.title}</span>
    </ItemTitle>
  )
}

/**
 * One notification. In the popover the whole row is a link to where it's fixed, and opening it marks it read. On the
 * list page the row is the same content, with the time, the unread dot and a button to mark it read or unread.
 */
export function NoticeRow({
  notice,
  variant,
  onNavigate,
}: {
  notice: Notice
  variant: "popover" | "list"
  onNavigate?: () => void
}) {
  const markRead = useMutation(api.notifications.markRead)
  const markUnread = useMutation(api.notifications.markUnread)
  const unread = !notice.read

  if (variant === "popover") {
    return (
      <Item
        size="sm"
        render={<Link href={notice.href} />}
        onClick={() => {
          if (unread) void markRead({ id: notice._id }).catch(() => {})
          onNavigate?.()
        }}
        className="flex-nowrap items-start rounded-xl px-3"
      >
        <ItemMedia>
          <NoticeMedia notice={notice} size="sm" />
        </ItemMedia>
        <ItemContent className="min-w-0 gap-1.5">
          <NoticeTitle notice={notice} />
          {notice.body && <ItemDescription className="line-clamp-2">{notice.body}</ItemDescription>}
          <NoticeSource notice={notice} />
        </ItemContent>
        <div className="flex shrink-0 items-center gap-2 pt-0.5">
          <span className="text-xs text-muted-foreground tabular-nums">{shortTime(notice.lastAt)}</span>
          <span className="flex w-2 justify-center">
            <UnreadDot unread={unread} />
          </span>
        </div>
      </Item>
    )
  }

  const label = unread ? "Mark as read" : "Mark as unread"
  const toggleName = unread ? `Mark ${notice.title} as read` : `Mark ${notice.title} as unread`
  const toggle = async () => {
    try {
      await (unread ? markRead : markUnread)({ id: notice._id })
    } catch (error) {
      toast.add({
        title: unread ? "Couldn't mark it as read" : "Couldn't mark it as unread",
        description: errorMessage(error),
        type: "error",
      })
    }
  }
  return (
    <Item variant="outline" className={cn("flex-nowrap items-start", unread && "bg-muted/40")}>
      <ItemMedia>
        <NoticeMedia notice={notice} size="default" />
      </ItemMedia>
      <ItemContent className="min-w-0 gap-2">
        <NoticeTitle notice={notice} />
        {notice.body && <ItemDescription>{notice.body}</ItemDescription>}
        <NoticeSource notice={notice}>
          <Link
            href={notice.href}
            onClick={() => {
              if (unread) void markRead({ id: notice._id }).catch(() => {})
            }}
            aria-label={`Open ${notice.title}`}
            className="font-medium text-foreground underline-offset-4 hover:underline"
          >
            Open
          </Link>
        </NoticeSource>
      </ItemContent>
      <ItemActions className="shrink-0 self-start">
        <span className="text-xs text-muted-foreground tabular-nums">{shortTime(notice.lastAt)}</span>
        <UnreadDot unread={unread} />
        <Tooltip>
          <TooltipTrigger render={<Button variant="ghost" size="icon-sm" aria-label={toggleName} onClick={() => void toggle()} />}>
            <Icon icon={unread ? Tick02Icon : MailOpen01Icon} />
          </TooltipTrigger>
          <TooltipContent>{label}</TooltipContent>
        </Tooltip>
      </ItemActions>
    </Item>
  )
}

export { useMarkAllRead }
