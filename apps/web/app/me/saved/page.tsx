"use client"

import * as React from "react"
import { useMutation, usePaginatedQuery, useQuery } from "convex/react"
import { api } from "@repo/backend/convex/_generated/api"
import type { Id } from "@repo/backend/convex/_generated/dataModel"
import { Icon } from "@/components/ui/icon"
import {
  Attachment01Icon,
  Bookmark02Icon,
  Delete02Icon,
  File01Icon,
  Image01Icon,
  LinkSquare02Icon,
  MusicNote01Icon,
  Video01Icon,
} from "@hugeicons/core-free-icons"

import { DiscordMarkdown, type MentionNames } from "@/components/app/discord-markdown"
import { GuildAvatar, UserAvatar } from "@/components/app/guild-avatar"
import { RowActions } from "@/components/app/row-actions"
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
  const items = [
    { value: ALL, label: "All servers" },
    ...(servers ?? []).map((s) => ({ value: s.guildId, label: s.name })),
  ]

  return (
    <>
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div className="flex flex-col gap-1">
          <h2 className="text-xl font-medium">Saved messages</h2>
          <p className="text-sm text-muted-foreground">
            React 🔖 to a message in any server with Otto to save it here. The text is copied when you save, so later
            edits in Discord don&apos;t show here.
          </p>
        </div>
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
              <SavedItem key={item._id} item={item} showServer={guildId === ALL} />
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

type SavedFile = { name: string; kind: "image" | "video" | "audio" | "file" }

type Saved = {
  _id: Id<"savedMessages">
  guildName: string
  guildIconUrl?: string
  channelName?: string
  url: string
  authorName: string
  authorAvatarUrl?: string
  content: string
  attachments: number
  files: SavedFile[]
  mentions: MentionNames
  postedAt: number
  savedAt: number
}

/** A saved message, laid out like a message in Discord: who wrote it, when, and what it said. */
function SavedItem({ item, showServer }: { item: Saved; showServer: boolean }) {
  const [removing, setRemoving] = React.useState(false)
  const where = item.channelName ? `#${item.channelName}` : "a channel"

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
        ) : item.attachments === 0 ? (
          <p className="text-sm text-muted-foreground">No text.</p>
        ) : null}
        {item.attachments > 0 && <Files item={item} />}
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

const FILE_ICONS = { image: Image01Icon, video: Video01Icon, audio: MusicNote01Icon, file: File01Icon }

/**
 * The message's files, by name. Otto doesn't keep copies (Discord's links to
 * them expire), so each one opens the message in Discord.
 */
function Files({ item }: { item: Saved }) {
  const chip =
    "inline-flex h-7 max-w-full items-center gap-1.5 border px-2 text-xs text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
  // Saves from before file names were kept only have a count.
  const unnamed = item.attachments - item.files.length
  return (
    <ul className="flex flex-wrap gap-2" aria-label="Files">
      {item.files.map((file, i) => (
        <li key={i} className="max-w-full">
          <a href={item.url} target="_blank" rel="noreferrer" title="Open the message to see it" className={chip}>
            <Icon icon={FILE_ICONS[file.kind]} className="size-3.5 shrink-0" />
            <span className="truncate">{file.name}</span>
          </a>
        </li>
      ))}
      {unnamed > 0 && (
        <li>
          <a href={item.url} target="_blank" rel="noreferrer" title="Open the message to see them" className={chip}>
            <Icon icon={Attachment01Icon} className="size-3.5 shrink-0" />
            {item.files.length > 0 ? `${unnamed} more` : unnamed === 1 ? "1 file" : `${unnamed} files`}
          </a>
        </li>
      )}
    </ul>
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
