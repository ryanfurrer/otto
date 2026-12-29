"use client"

import * as React from "react"
import { useAction, useMutation, usePaginatedQuery, useQuery } from "convex/react"
import { usePathname, useRouter, useSearchParams } from "next/navigation"
import type { FunctionReturnType } from "convex/server"
import { api } from "@repo/backend/convex/_generated/api"
import { REFRESH_WITHIN_MS } from "@repo/backend/convex/lib/media"
import { Icon } from "@/components/ui/icon"
import {
  Bookmark02Icon,
  Cancel01Icon,
  Delete02Icon,
  LinkSquare02Icon,
  SearchIcon,
} from "@hugeicons/core-free-icons"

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
import { Empty, EmptyContent, EmptyDescription, EmptyHeader, EmptyMedia, EmptyTitle } from "@/components/ui/empty"
import { InputGroup, InputGroupAddon, InputGroupButton, InputGroupInput } from "@/components/ui/input-group"
import { Item, ItemContent, ItemDescription, ItemGroup, ItemMedia, ItemTitle } from "@/components/ui/item"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"
import { Skeleton } from "@/components/ui/skeleton"
import { Spinner } from "@/components/ui/spinner"
import { toast } from "@/components/ui/toast"
import { track } from "@/lib/analytics"
import { errorMessage } from "@/lib/errors"
import { fullTime, timeAgo } from "@/lib/time"
import { cn } from "@/lib/utils"

const PAGE_SIZE = 20
const ALL = "all"
/** Most saved messages to ask fresh links for at once (refreshMedia's limit). */
const REFRESH_IDS_MAX = 50
/** How long typing pauses before the board searches. */
const SEARCH_DEBOUNCE_MS = 300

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
 * The search in the URL (`?q=`), and what's typed in the field. Typing
 * updates the URL once it pauses, so a search can be shared or reloaded.
 */
function useSearchQuery() {
  const router = useRouter()
  const pathname = usePathname()
  const searchParams = useSearchParams()
  const search = (searchParams.get("q") ?? "").trim()
  const [input, setInput] = React.useState(search)
  // The search this field last put in the URL. When the URL changes some
  // other way (a link to this page, say), the field follows it.
  const [requested, setRequested] = React.useState(search)
  const [seen, setSeen] = React.useState(search)
  if (search !== seen) {
    setSeen(search)
    if (search !== requested) {
      setRequested(search)
      if (search !== input.trim()) setInput(search)
    }
  }

  const setSearch = React.useCallback(
    (value: string) => {
      setRequested(value)
      const params = new URLSearchParams(searchParams.toString())
      if (value) params.set("q", value)
      else params.delete("q")
      const query = params.toString()
      router.replace(query ? `${pathname}?${query}` : pathname, { scroll: false })
    },
    [pathname, router, searchParams]
  )

  React.useEffect(() => {
    const value = input.trim()
    if (value === search) return
    const timer = setTimeout(() => setSearch(value), SEARCH_DEBOUNCE_MS)
    return () => clearTimeout(timer)
  }, [input, search, setSearch])

  const clear = React.useCallback(() => {
    setInput("")
    setSearch("")
  }, [setSearch])

  return { search, input, setInput, clear, pending: input.trim() !== search }
}

export default function SavedPage() {
  return (
    <React.Suspense
      fallback={
        <div className="flex flex-col gap-4">
          <Skeleton className="h-28" />
          <Skeleton className="h-28" />
        </div>
      }
    >
      <SavedBoard />
    </React.Suspense>
  )
}

/**
 * Your saved board: messages you saved by reacting 🔖, newest first, from
 * every server. The text was copied when you saved it, and is shown the way
 * Discord shows it. Search finds them by text, author, server or channel.
 */
function SavedBoard() {
  const [guildId, setGuildId] = React.useState<string>(ALL)
  const { search, input, setInput, clear, pending } = useSearchQuery()
  const servers = useQuery(api.access.myServers)
  const { results, status, loadMore } = usePaginatedQuery(
    api.saved.list,
    { guildId: guildId === ALL ? undefined : guildId, search: search || undefined },
    { initialNumItems: PAGE_SIZE }
  )
  const media = useFreshMedia(results)
  const items = [
    { value: ALL, label: "All servers" },
    ...(servers ?? []).map((s) => ({ value: s.guildId, label: s.name })),
  ]

  return (
    <>
      <p className="max-w-prose text-sm text-muted-foreground">
        React 🔖 to a message in any server with Otto to save it here. The text is copied when you save, so later
        edits in Discord don&apos;t show here.
      </p>

      <div className="flex flex-col gap-3 sm:flex-row sm:items-center">
        <InputGroup className="sm:flex-1">
          <InputGroupAddon>
            {pending || (search && status === "LoadingFirstPage") ? <Spinner /> : <Icon icon={SearchIcon} />}
          </InputGroupAddon>
          <InputGroupInput
            value={input}
            onChange={(event) => setInput(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === "Escape" && input) {
                event.preventDefault()
                clear()
              }
            }}
            placeholder="Search by text, author or server"
            aria-label="Search saved messages"
            enterKeyHint="search"
            maxLength={200}
          />
          {input && (
            <InputGroupAddon align="inline-end">
              <InputGroupButton size="icon-xs" aria-label="Clear search" onClick={clear}>
                <Icon icon={Cancel01Icon} />
              </InputGroupButton>
            </InputGroupAddon>
          )}
        </InputGroup>
        <Select items={items} value={guildId} onValueChange={(value) => setGuildId((value as string) ?? ALL)}>
          <SelectTrigger className="w-full sm:w-fit sm:max-w-48 sm:shrink-0" aria-label="Server">
            <SelectValue className="min-w-0" />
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
      ) : results.length === 0 && search ? (
        <Empty className="border">
          <EmptyHeader>
            <EmptyMedia variant="icon">
              <Icon icon={SearchIcon} />
            </EmptyMedia>
            <EmptyTitle>No saved messages match “{search}”</EmptyTitle>
            <EmptyDescription>
              {guildId === ALL
                ? "Search looks at the text, who wrote it, and the server and channel it came from."
                : "Only this server's saves are searched. Pick All servers to search everything."}
            </EmptyDescription>
          </EmptyHeader>
          <EmptyContent>
            <Button variant="outline" onClick={clear}>
              Clear search
            </Button>
          </EmptyContent>
        </Empty>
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
                track("saved_message_removed")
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
