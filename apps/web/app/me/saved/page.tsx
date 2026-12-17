"use client"

import * as React from "react"
import { useMutation, usePaginatedQuery, useQuery } from "convex/react"
import { api } from "@repo/backend/convex/_generated/api"
import type { Id } from "@repo/backend/convex/_generated/dataModel"
import { Icon } from "@/components/ui/icon"
import { Attachment01Icon, Bookmark02Icon, Delete02Icon, LinkSquare02Icon } from "@hugeicons/core-free-icons"

import { GuildAvatar, UserAvatar } from "@/components/app/guild-avatar"
import { Button } from "@/components/ui/button"
import { Card, CardContent, CardFooter, CardHeader } from "@/components/ui/card"
import { Empty, EmptyDescription, EmptyHeader, EmptyMedia, EmptyTitle } from "@/components/ui/empty"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"
import { Skeleton } from "@/components/ui/skeleton"
import { Spinner } from "@/components/ui/spinner"
import { toast } from "@/components/ui/toast"
import { errorMessage } from "@/lib/errors"
import { timeAgo } from "@/lib/time"

const PAGE_SIZE = 20
const ALL = "all"

/**
 * Your saved board: messages you saved by reacting 🔖, newest first, from
 * every server. The text was copied when you saved it.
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
          <Skeleton className="h-32" />
          <Skeleton className="h-32" />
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
        <div className="flex flex-col gap-4">
          {results.map((item) => (
            <SavedCard key={item._id} item={item} />
          ))}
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
  postedAt: number
  savedAt: number
}

function SavedCard({ item }: { item: Saved }) {
  const remove = useMutation(api.saved.remove)
  const [removing, setRemoving] = React.useState(false)

  return (
    <Card size="sm">
      <CardHeader className="flex items-center gap-2">
        <UserAvatar name={item.authorName} avatarUrl={item.authorAvatarUrl} className="size-6" />
        <span className="truncate font-medium">{item.authorName}</span>
        <span className="shrink-0 text-xs text-muted-foreground" title={new Date(item.postedAt).toLocaleString()}>
          {timeAgo(item.postedAt)}
        </span>
      </CardHeader>
      <CardContent className="flex flex-col gap-2">
        {item.content ? (
          <p className="line-clamp-[12] text-sm break-words whitespace-pre-wrap">{item.content}</p>
        ) : (
          <p className="text-sm text-muted-foreground">No text.</p>
        )}
        {item.attachments > 0 && (
          <p className="flex items-center gap-1.5 text-xs text-muted-foreground">
            <Icon icon={Attachment01Icon} className="size-3.5" />
            {item.attachments === 1 ? "1 file" : `${item.attachments} files`} (open the message to see{" "}
            {item.attachments === 1 ? "it" : "them"})
          </p>
        )}
      </CardContent>
      <CardFooter className="flex flex-wrap items-center gap-2">
        <span className="flex min-w-0 flex-1 items-center gap-1.5 text-xs text-muted-foreground">
          <GuildAvatar name={item.guildName} iconUrl={item.guildIconUrl} className="size-4" />
          <span className="truncate">
            {item.guildName}
            {item.channelName && ` (#${item.channelName})`}
          </span>
        </span>
        <Button variant="outline" size="sm" render={<a href={item.url} target="_blank" rel="noreferrer" />}>
          Open in Discord
          <Icon icon={LinkSquare02Icon} data-icon="inline-end" />
        </Button>
        <Button
          variant="ghost"
          size="icon-sm"
          aria-label="Remove from saved"
          disabled={removing}
          onClick={async () => {
            setRemoving(true)
            try {
              await remove({ id: item._id })
              toast.add({ title: "Removed from saved", type: "success" })
            } catch (error) {
              setRemoving(false)
              toast.add({ title: "Couldn't remove it", description: errorMessage(error), type: "error" })
            }
          }}
        >
          {removing ? <Spinner /> : <Icon icon={Delete02Icon} />}
        </Button>
      </CardFooter>
    </Card>
  )
}
