"use client"

import * as React from "react"
import { useAction, useMutation, useQuery } from "convex/react"
import { api } from "@repo/backend/convex/_generated/api"
import type { FunctionReturnType } from "convex/server"
import { Icon } from "@/components/ui/icon"
import {
  Add01Icon,
  Delete02Icon,
  LiveStreaming01Icon,
  PencilEdit01Icon,
  TwitchIcon,
  YoutubeIcon,
} from "@hugeicons/core-free-icons"
import {
  DEFAULT_TEMPLATES,
  PLATFORM_NAMES,
  STREAM_TEMPLATE_MAX,
  renderTemplate,
  type Platform,
} from "@repo/backend/convex/lib/streamTemplates"

import { UserAvatar } from "@/components/app/guild-avatar"
import { useGuild } from "@/components/app/guild-context"
import { atLimit, ListLimitFooter } from "@/components/app/list-limit"
import { LiveAlertDefaultSetting, useLiveAlertDefault } from "@/components/app/live-alert-default"
import { ChannelSelect, PingRolesPicker } from "@/components/app/pickers"
import { PostProblems } from "@/components/app/post-problems"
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
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog"
import { Empty, EmptyContent, EmptyDescription, EmptyHeader, EmptyMedia, EmptyTitle } from "@/components/ui/empty"
import { Field, FieldDescription, FieldGroup, FieldLabel } from "@/components/ui/field"
import { Input } from "@/components/ui/input"
import { Item, ItemContent, ItemDescription, ItemGroup, ItemMedia, ItemTitle } from "@/components/ui/item"
import { Skeleton } from "@/components/ui/skeleton"
import { Spinner } from "@/components/ui/spinner"
import { Textarea } from "@/components/ui/textarea"
import { toast } from "@/components/ui/toast"
import { errorMessage } from "@/lib/errors"
import { useNewFromUrl } from "@/lib/open-from-url"
import { useControlledOpen } from "@/lib/use-controlled-open"

type Subscription = FunctionReturnType<typeof api.streams.list>[number]

const PLATFORM_ICONS = { twitch: TwitchIcon, youtube: YoutubeIcon } as const

/** Mirrors the backend's check, so the dialog can preview the right default. */
function platformFor(input: string): Platform {
  const text = input.trim()
  return /(^|\/\/|\.)(youtube\.com|youtu\.be)\b/i.test(text) || text.startsWith("@") || /^UC[\w-]{22}$/.test(text)
    ? "youtube"
    : "twitch"
}

export default function StreamsPage() {
  const { guildId } = useGuild()
  const subs = useQuery(api.streams.list, { guildId })
  const limits = useQuery(api.guilds.listLimits, { guildId })
  const full = !!subs && atLimit(subs.length, limits?.liveAlerts)
  const defaultChannel = useLiveAlertDefault()
  const [newOpen, setNewOpen] = useNewFromUrl()
  // Asked for a new one (from the command palette) at the limit: don't open it later by surprise.
  if (newOpen && full) setNewOpen(false)

  return (
    <div className="flex max-w-3xl flex-col gap-6">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <p className="max-w-prose text-sm text-muted-foreground">
          Post an alert when a Twitch or YouTube channel goes live. Twitch alerts arrive within seconds. YouTube alerts
          usually take a minute or two, and at most about five.
        </p>
        <StreamDialog
          open={newOpen}
          onOpenChange={setNewOpen}
          trigger={
            <Button disabled={full}>
              <Icon icon={Add01Icon} data-icon="inline-start" />
              New live alert
            </Button>
          }
        />
      </div>

      <LiveAlertDefaultSetting value={defaultChannel} alerts={subs} />
      <PostProblems feature="liveAlerts" />

      {subs === undefined ? (
        <>
          <Skeleton className="h-20" />
          <Skeleton className="h-20" />
        </>
      ) : subs.length === 0 ? (
        <Empty className="border">
          <EmptyHeader>
            <EmptyMedia variant="icon">
              <Icon icon={LiveStreaming01Icon} />
            </EmptyMedia>
            <EmptyTitle>No live alerts</EmptyTitle>
            <EmptyDescription>Add a Twitch or YouTube channel to get notified when it goes live.</EmptyDescription>
          </EmptyHeader>
          <EmptyContent>
            <StreamDialog trigger={<Button>New live alert</Button>} />
          </EmptyContent>
        </Empty>
      ) : (
        <>
          <ItemGroup>
            {subs.map((sub) => (
              <StreamItem key={sub._id} sub={sub} />
            ))}
          </ItemGroup>
          <ListLimitFooter count={subs.length} max={limits?.liveAlerts} things="live alerts" />
        </>
      )}
    </div>
  )
}

function StreamItem({ sub }: { sub: Subscription }) {
  const { channelName, roleName } = useGuild()
  const [editing, setEditing] = React.useState(false)
  const [removing, setRemoving] = React.useState(false)
  return (
    <Item variant="outline">
      <ItemMedia>
        <UserAvatar name={sub.source?.displayName ?? "?"} avatarUrl={sub.source?.avatarUrl} className="size-10" />
      </ItemMedia>
      <ItemContent>
        <ItemTitle>
          <a href={sub.source?.url} target="_blank" rel="noreferrer" className="hover:underline">
            {sub.source?.displayName}
          </a>
          {sub.source && (
            <Badge variant="outline">
              <Icon icon={PLATFORM_ICONS[sub.source.platform]} data-icon="inline-start" />
              {PLATFORM_NAMES[sub.source.platform]}
            </Badge>
          )}
          {sub.source?.isLive && (
            <Badge variant="destructive" render={<a href={sub.source.liveUrl} target="_blank" rel="noreferrer" />}>
              Live
            </Badge>
          )}
          {sub.pingRoleIds.length > 0 && (
            <Badge variant="outline">Pings {sub.pingRoleIds.map(roleName).join(", ")}</Badge>
          )}
          {sub.template && <Badge variant="outline">Custom message</Badge>}
        </ItemTitle>
        <ItemDescription>Posts in {channelName(sub.channelId)}</ItemDescription>
      </ItemContent>
      <RowActions
        actions={[
          { label: "Edit", icon: PencilEdit01Icon, onSelect: () => setEditing(true) },
          { label: "Remove", icon: Delete02Icon, onSelect: () => setRemoving(true), destructive: true },
        ]}
      />
      <StreamDialog subscription={sub} open={editing} onOpenChange={setEditing} />
      <RemoveStream subscription={sub} open={removing} onOpenChange={setRemoving} />
    </Item>
  )
}

function preview(template: string, streamer: string, platform: Platform) {
  const handle = streamer.toLowerCase().replace(/[^a-z0-9_]/g, "")
  return renderTemplate(template, {
    streamer,
    title: "Late night ranked grind",
    game: platform === "twitch" ? "Some Game" : "",
    url: platform === "twitch" ? `https://twitch.tv/${handle}` : "https://www.youtube.com/watch?v=dQw4w9WgXcQ",
  })
}

function StreamDialog({
  subscription,
  trigger,
  ...control
}: {
  subscription?: Subscription
  trigger?: React.ReactElement
  open?: boolean
  onOpenChange?: (open: boolean) => void
}) {
  const { guildId } = useGuild()
  const limits = useQuery(api.guilds.listLimits, { guildId })
  const add = useAction(api.streams.add)
  const update = useMutation(api.streams.update)
  const [open, setOpen] = useControlledOpen(control)
  const [pending, setPending] = React.useState(false)
  const [url, setUrl] = React.useState("")
  const [channelId, setChannelId] = React.useState<string | null>(null)
  const [pingRoleIds, setPingRoleIds] = React.useState<string[]>([])
  const [template, setTemplate] = React.useState("")
  // New alerts start in the server's default channel, when Otto can post there.
  const defaultChannel = useLiveAlertDefault()
  const defaultChannelId = defaultChannel.status === "ok" ? defaultChannel.channelId : null
  const [pickedChannel, setPickedChannel] = React.useState(false)

  // Fill the form each time the dialog opens, however it was opened.
  const [filledFor, setFilledFor] = React.useState(false)
  if (open !== filledFor) {
    setFilledFor(open)
    if (open) {
      setUrl(subscription?.source?.url ?? "")
      setChannelId(subscription?.channelId ?? defaultChannelId)
      setPickedChannel(false)
      setPingRoleIds(subscription?.pingRoleIds ?? [])
      setTemplate(subscription?.template ?? "")
    }
  }
  // Opened before the default loaded (from a link to ?new): fill it in once it arrives.
  if (open && !subscription && !pickedChannel && channelId === null && defaultChannelId) {
    setChannelId(defaultChannelId)
  }

  const platform = subscription?.source?.platform ?? platformFor(url)
  const defaultTemplate = DEFAULT_TEMPLATES[platform]
  const streamerName =
    subscription?.source?.displayName ?? (url.split(/[/?#]/).filter(Boolean).pop()?.replace(/^@/, "") || "Streamer")

  const submit = async (event: React.FormEvent) => {
    event.preventDefault()
    if (!channelId) return
    setPending(true)
    try {
      if (subscription) {
        await update({ guildId, subscriptionId: subscription._id, channelId, pingRoleIds, template: template || null })
        toast.add({ title: "Saved", type: "success" })
      } else {
        const result = await add({
          guildId,
          url,
          channelId,
          pingRoleIds,
          template: template || undefined,
        })
        toast.add({ title: `Following ${result.displayName} on ${PLATFORM_NAMES[result.platform]}`, type: "success" })
      }
      setOpen(false)
    } catch (error) {
      toast.add({ title: "Couldn't save", description: errorMessage(error), type: "error" })
    } finally {
      setPending(false)
    }
  }

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      {trigger && <DialogTrigger render={trigger} />}
      <DialogContent>
        <form onSubmit={submit} className="flex flex-col gap-6">
          <DialogHeader>
            <DialogTitle>{subscription ? `Edit ${subscription.source?.displayName}` : "New live alert"}</DialogTitle>
            <DialogDescription>An alert is posted each time the channel goes live.</DialogDescription>
          </DialogHeader>
          <FieldGroup>
            {!subscription && (
              <Field>
                <FieldLabel htmlFor="stream-url">Channel link</FieldLabel>
                <Input
                  id="stream-url"
                  required
                  value={url}
                  onChange={(e) => setUrl(e.target.value)}
                  placeholder="https://twitch.tv/name"
                />
                <FieldDescription>
                  A Twitch link, or a YouTube link like https://www.youtube.com/@name.
                </FieldDescription>
              </Field>
            )}
            <Field>
              <FieldLabel htmlFor="stream-channel">Post in</FieldLabel>
              <ChannelSelect
                id="stream-channel"
                value={channelId}
                onChange={(next) => {
                  setPickedChannel(true)
                  setChannelId(next)
                }}
              />
              <FieldDescription>
                {!subscription && defaultChannelId && channelId === defaultChannelId
                  ? "The server's default channel for live alerts. "
                  : ""}
                The bot needs Send Messages and Embed Links there.
              </FieldDescription>
            </Field>
            <Field>
              <FieldLabel htmlFor="stream-ping">Ping</FieldLabel>
              <PingRolesPicker id="stream-ping" value={pingRoleIds} onChange={setPingRoleIds} />
              {limits?.pingRoles != null && (
                <FieldDescription>
                  Up to {limits.pingRoles} {limits.pingRoles === 1 ? "role" : "roles"}.
                </FieldDescription>
              )}
            </Field>
            <Field>
              <FieldLabel htmlFor="stream-template">Message</FieldLabel>
              <Textarea
                id="stream-template"
                maxLength={STREAM_TEMPLATE_MAX}
                value={template}
                onChange={(e) => setTemplate(e.target.value)}
                placeholder={defaultTemplate}
              />
              <FieldDescription>
                Use {"{streamer}"}, {"{title}"} and {"{url}"}
                {platform === "twitch" && <>, plus {"{game}"} on Twitch</>}. Preview:{" "}
                {preview(template || defaultTemplate, streamerName, platform)}
              </FieldDescription>
            </Field>
          </FieldGroup>
          <DialogFooter>
            <Button type="submit" disabled={pending || !channelId || (!subscription && !url.trim())}>
              {pending && <Spinner data-icon="inline-start" />}
              {subscription ? "Save" : "Add live alert"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}

function RemoveStream({
  subscription,
  open,
  onOpenChange,
}: {
  subscription: Subscription
  open: boolean
  onOpenChange: (open: boolean) => void
}) {
  const { guildId } = useGuild()
  const remove = useMutation(api.streams.remove)
  const name = subscription.source?.displayName ?? "this channel"
  return (
    <AlertDialog open={open} onOpenChange={onOpenChange}>
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>Remove {name}?</AlertDialogTitle>
          <AlertDialogDescription>
            Otto stops posting when {name} goes live. You can add the channel again at any time.
          </AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel>Cancel</AlertDialogCancel>
          <AlertDialogAction
            variant="destructive"
            onClick={async () => {
              try {
                await remove({ guildId, subscriptionId: subscription._id })
                toast.add({ title: `Removed ${name}`, type: "success" })
              } catch (error) {
                toast.add({ title: "Couldn't remove", description: errorMessage(error), type: "error" })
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
