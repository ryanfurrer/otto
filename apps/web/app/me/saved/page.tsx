"use client"

import * as React from "react"
import { useAction, useMutation, usePaginatedQuery, useQuery } from "convex/react"
import type { FunctionReturnType } from "convex/server"
import { api } from "@repo/backend/convex/_generated/api"
import { REFRESH_WITHIN_MS } from "@repo/backend/convex/lib/media"
import { Icon } from "@/components/ui/icon"
import { Bookmark02Icon, Delete02Icon, LinkSquare02Icon } from "@hugeicons/core-free-icons"

import { DiscordMarkdown } from "@/components/app/discord-markdown"
import { GuildAvatar, UserAvatar } from "@/components/app/guild-avatar"
import { RowActions } from "@/components/app/row-actions"
import { LightboxGroup } from "@/components/app/image-lightbox"
import { SavedEmbeds, SavedFiles, savedMedia, type MediaContext } from "@/components/app/saved-media"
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
import { Button } from "@/components/ui/button"
import { Empty, EmptyDescription, EmptyHeader, EmptyMedia, EmptyTitle } from "@/components/ui/empty"
import { Item, ItemContent, ItemDescription, ItemGroup, ItemMedia, ItemTitle } from "@/components/ui/item"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"
import { Skeleton } from "@/components/ui/skeleton"
import { Spinner } from "@/components/ui/spinner"
import { toast } from "@/components/ui/toast"
import { errorMessage } from "@/lib/errors"
import { fullTime, timeAgo } from "@/lib/time"
import { cn } from "@/lib/utils"

const PAGE_SIZE = 20
const ALL = "all"
/** Most saved messages to ask fresh links for at once (refreshMedia's limit). */
const REFRESH_IDS_MAX = 50

/**
 * Discord's links to files expire after about a day. When the board shows
 * messages whose links expire within the hour, it asks for fresh ones, once
 * per message per visit. Until they come, expired images show a gray box.
 * A file whose refresh failed shows its name, with "Try again" to ask now.
 */
function useFreshMedia(results: Saved[]): MediaContext {
  const refresh = useAction(api.saved.refreshMedia)
  const [now] = React.useState(() => Date.now())
  const asked = React.useRef(new Set<string>())
  const [refreshFailed, setRefreshFailed] = React.useState(false)

  React.useEffect(() => {
    const soon = Date.now() + REFRESH_WITHIN_MS
    const ids = results
      .filter((item) => item.mediaExpiresAt !== undefined && item.mediaExpiresAt < soon && !asked.current.has(item._id))
      .map((item) => item._id)
    for (const id of ids) asked.current.add(id)
    for (let i = 0; i < ids.length; i += REFRESH_IDS_MAX) {
      refresh({ ids: ids.slice(i, i + REFRESH_IDS_MAX) }).catch((error) => {
        console.error("Couldn't refresh saved images", error)
        setRefreshFailed(true)
      })
    }
  }, [results, refresh])

  const retry = React.useCallback(
    async (id: Saved["_id"], url: string) => {
      try {
        const result = await refresh({ ids: [id], retry: [url] })
        if (result.rateLimitedUntil !== undefined) {
          const minutes = Math.max(1, Math.ceil((result.rateLimitedUntil - Date.now()) / 60_000))
          toast.add({
            title: "Couldn't load it yet",
            description: `Discord asked Otto to slow down. Try again in ${minutes === 1 ? "a minute" : `${minutes} minutes`}.`,
            type: "error",
          })
        } else if (result.failed > 0) {
          toast.add({
            title: "Couldn't load it",
            description: "Discord couldn't find the file. Open the message to see it.",
            type: "error",
          })
        }
      } catch (error) {
        toast.add({ title: "Couldn't load it", description: errorMessage(error), type: "error" })
      }
    },
    [refresh]
  )

  return React.useMemo(() => ({ now, refreshFailed, retry }), [now, refreshFailed, retry])
}

/**
 * Your saved board: messages you saved by reacting 🔖, newest first, from
 * every server. The text was copied when you saved it, and is shown the way
 * Discord shows it.
 */
export default function SavedPage() {
  const [guildId, setGuildId] = React.useState<string>(ALL)
  const servers = useQuery(api.access.myServers)
  const { results, status, loadMore } = usePaginatedQuery(
    api.saved.list,
    { guildId: guildId === ALL ? undefined : guildId },
    { initialNumItems: PAGE_SIZE }
  )
  const media = useFreshMedia(results)
  const items = [
    { value: ALL, label: "All servers" },
    ...(servers ?? []).map((s) => ({ value: s.guildId, label: s.name })),
  ]

  return (
    <>
      <div className="flex flex-wrap items-end justify-between gap-4">
        <p className="max-w-prose text-sm text-muted-foreground">
          React 🔖 to a message in any server with Otto to save it here. The text is copied when you save, so later
          edits in Discord don&apos;t show here.
        </p>
        <Select items={items} value={guildId} onValueChange={(value) => setGuildId((value as string) ?? ALL)}>
          <SelectTrigger className="w-48" aria-label="Server">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            {items.map((item) => (
              <SelectItem key={item.value} value={item.value}>
                {item.label}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </div>

      {status === "LoadingFirstPage" ? (
        <div className="flex flex-col gap-4">
          <Skeleton className="h-28" />
          <Skeleton className="h-28" />
        </div>
      ) : results.length === 0 ? (
        <Empty className="border">
          <EmptyHeader>
            <EmptyMedia variant="icon">
              <Icon icon={Bookmark02Icon} />
            </EmptyMedia>
            <EmptyTitle>{guildId === ALL ? "Nothing saved yet" : "Nothing saved from this server"}</EmptyTitle>
            <EmptyDescription>
              React 🔖 to a message in Discord and it shows up here. Take the 🔖 off to un-save it.
            </EmptyDescription>
          </EmptyHeader>
        </Empty>
      ) : (
        <div className="flex flex-col gap-6">
          <ItemGroup>
            {results.map((item) => (
              <SavedItem key={item._id} item={item} showServer={guildId === ALL} media={media} />
            ))}
          </ItemGroup>
          {status !== "Exhausted" && (
            <Button
              variant="outline"
              className="self-center"
              disabled={status === "LoadingMore"}
              onClick={() => loadMore(PAGE_SIZE)}
            >
              {status === "LoadingMore" && <Spinner data-icon="inline-start" />}
              Show more
            </Button>
          )}
        </div>
      )}
    </>
  )
}

type Saved = FunctionReturnType<typeof api.saved.list>["page"][number]

/** A saved message, laid out like a message in Discord: who wrote it, when, and what it said. */
function SavedItem({ item, showServer, media }: { item: Saved; showServer: boolean; media: MediaContext }) {
  const [removing, setRemoving] = React.useState(false)
  const where = item.channelName ? `#${item.channelName}` : "a channel"
  // The message's images and videos, so clicking one opens a viewer that steps through them all.
  const gallery = React.useMemo(() => savedMedia(item, media), [item, media])

  return (
    <Item variant="outline" className="items-start">
      {/* On phones the avatar moves into the name's line, so the message gets the full width. */}
      <ItemMedia className="max-sm:hidden">
        <UserAvatar name={item.authorName} avatarUrl={item.authorAvatarUrl} className="size-10" />
      </ItemMedia>
      <ItemContent className="min-w-0 gap-2">
        <ItemTitle>
          <UserAvatar name={item.authorName} avatarUrl={item.authorAvatarUrl} className="size-6 sm:hidden" />
          {item.authorName}
          <time
            dateTime={new Date(item.postedAt).toISOString()}
            title={fullTime.format(item.postedAt)}
            className="shrink-0 text-xs font-normal text-muted-foreground"
          >
            {timeAgo(item.postedAt)}
          </time>
        </ItemTitle>
        {item.content ? (
          <Clamped>
            <DiscordMarkdown text={item.content} mentions={item.mentions} />
          </Clamped>
        ) : item.attachments === 0 && item.embeds.length === 0 ? (
          <p className="text-sm text-muted-foreground">No text.</p>
        ) : null}
        <LightboxGroup items={gallery} discordUrl={item.url}>
          <SavedFiles item={item} ctx={media} />
          <SavedEmbeds item={item} ctx={media} />
        </LightboxGroup>
        <ItemDescription className="mt-1 flex items-center gap-1.5 text-xs">
          {showServer ? (
            <>
              <GuildAvatar
                name={item.guildName}
                iconUrl={item.guildIconUrl}
                className="size-4"
                fallbackClassName="text-[0.5rem]"
              />
              <span className="min-w-0 truncate">
                {item.guildName} ({where}), saved {timeAgo(item.savedAt)}
              </span>
            </>
          ) : (
            <span className="min-w-0 truncate">
              In {where}, saved {timeAgo(item.savedAt)}
            </span>
          )}
        </ItemDescription>
      </ItemContent>
      <RowActions
        actions={[
          {
            label: "Open in Discord",
            icon: LinkSquare02Icon,
            onSelect: () => window.open(item.url, "_blank", "noopener,noreferrer"),
          },
          { label: "Remove", icon: Delete02Icon, onSelect: () => setRemoving(true), destructive: true },
        ]}
      />
      <RemoveSaved item={item} open={removing} onOpenChange={setRemoving} />
    </Item>
  )
}

/** How tall a long message gets before it's cut off with "Show all". */
const CLAMP_HEIGHT = "max-h-60"

/** Cuts off a long message, with a button to show the rest. */
function Clamped({ children }: { children: React.ReactNode }) {
  const ref = React.useRef<HTMLDivElement>(null)
  const [overflows, setOverflows] = React.useState(false)
  const [open, setOpen] = React.useState(false)

  React.useEffect(() => {
    const el = ref.current
    if (!el) return
    const observer = new ResizeObserver(() => setOverflows(el.scrollHeight > el.clientHeight + 1))
    observer.observe(el)
    return () => observer.disconnect()
  }, [])

  return (
    <div className="flex flex-col items-start gap-1">
      <div
        ref={ref}
        className={cn(
          "relative w-full",
          !open && [CLAMP_HEIGHT, "overflow-hidden"],
          !open && overflows && "mask-b-from-[calc(100%-3rem)] mask-b-to-100%"
        )}
      >
        {children}
      </div>
      {(overflows || open) && (
        <Button variant="link" size="xs" className="h-auto px-0" onClick={() => setOpen(!open)}>
          {open ? "Show less" : "Show all"}
        </Button>
      )}
    </div>
  )
}

function RemoveSaved({
  item,
  open,
  onOpenChange,
}: {
  item: Saved
  open: boolean
  onOpenChange: (open: boolean) => void
}) {
  const remove = useMutation(api.saved.remove)
  const name = `${item.authorName}'s message`
  return (
    <AlertDialog open={open} onOpenChange={onOpenChange}>
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>Remove {name}?</AlertDialogTitle>
          <AlertDialogDescription>
            It comes off your saved board and stays in Discord. To save it again, take your 🔖 off the message and add
            it back.
          </AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel>Cancel</AlertDialogCancel>
          <AlertDialogAction
            variant="destructive"
            onClick={async () => {
              try {
                await remove({ id: item._id })
                toast.add({ title: `Removed ${name}`, type: "success" })
              } catch (error) {
                toast.add({ title: "Couldn't remove it", description: errorMessage(error), type: "error" })
              }
            }}
          >
            Remove
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  )
}
