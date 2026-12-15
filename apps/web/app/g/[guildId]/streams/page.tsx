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
import { ChannelSelect, PingRoleSelect } from "@/components/app/pickers"
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
  AlertDialogTrigger,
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
import {
  Empty,
  EmptyContent,
  EmptyDescription,
  EmptyHeader,
  EmptyMedia,
  EmptyTitle,
} from "@/components/ui/empty"
import { Field, FieldDescription, FieldGroup, FieldLabel } from "@/components/ui/field"
import { Input } from "@/components/ui/input"
import {
  Item,
  ItemActions,
  ItemContent,
  ItemDescription,
  ItemGroup,
  ItemMedia,
  ItemTitle,
} from "@/components/ui/item"
import { Skeleton } from "@/components/ui/skeleton"
import { Spinner } from "@/components/ui/spinner"
import { Textarea } from "@/components/ui/textarea"
import { toast } from "@/components/ui/toast"
import { errorMessage } from "@/lib/errors"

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
  const { guildId, channelName, roleName } = useGuild()
  const subs = useQuery(api.streams.list, { guildId })

  return (
    <div className="flex max-w-3xl flex-col gap-6">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <p className="max-w-prose text-sm text-muted-foreground">
          Post an alert when a Twitch or YouTube channel goes live. Twitch alerts arrive within
          seconds. YouTube alerts usually take a minute or two, and at most about five.
        </p>
        <StreamDialog
          trigger={
            <Button>
              <Icon icon={Add01Icon} data-icon="inline-start" />
              Add channel
            </Button>
          }
        />
      </div>

      {subs === undefined ? (
        <Skeleton className="h-20" />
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
            <StreamDialog trigger={<Button>Add channel</Button>} />
          </EmptyContent>
        </Empty>
      ) : (
        <ItemGroup>
          {subs.map((sub) => (
            <Item key={sub._id} variant="outline">
              <ItemMedia>
                <UserAvatar
                  name={sub.source?.displayName ?? "?"}
                  avatarUrl={sub.source?.avatarUrl}
                  className="size-10"
                />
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
                  {sub.pingRoleId && <Badge variant="outline">Pings {roleName(sub.pingRoleId)}</Badge>}
                  {sub.template && <Badge variant="outline">Custom message</Badge>}
                </ItemTitle>
                <ItemDescription>
                  Posts in {channelName(sub.channelId)}
                </ItemDescription>
              </ItemContent>
              <ItemActions>
                <StreamDialog
                  subscription={sub}
                  trigger={
                    <Button variant="ghost" size="icon" aria-label={`Edit ${sub.source?.displayName}`}>
                      <Icon icon={PencilEdit01Icon} />
                    </Button>
                  }
                />
                <RemoveStream subscription={sub} />
              </ItemActions>
            </Item>
          ))}
        </ItemGroup>
      )}
    </div>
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

function StreamDialog({ subscription, trigger }: { subscription?: Subscription; trigger: React.ReactElement }) {
  const { guildId } = useGuild()
  const add = useAction(api.streams.add)
  const update = useMutation(api.streams.update)
  const [open, setOpen] = React.useState(false)
  const [pending, setPending] = React.useState(false)
  const [url, setUrl] = React.useState("")
  const [channelId, setChannelId] = React.useState<string | null>(null)
  const [pingRoleId, setPingRoleId] = React.useState<string | null>(null)
  const [template, setTemplate] = React.useState("")

  const onOpenChange = (next: boolean) => {
    if (next) {
      setUrl(subscription?.source?.url ?? "")
      setChannelId(subscription?.channelId ?? null)
      setPingRoleId(subscription?.pingRoleId ?? null)
      setTemplate(subscription?.template ?? "")
    }
    setOpen(next)
  }

  const platform = subscription?.source?.platform ?? platformFor(url)
  const defaultTemplate = DEFAULT_TEMPLATES[platform]
  const streamerName =
    subscription?.source?.displayName ??
    (url.split(/[/?#]/).filter(Boolean).pop()?.replace(/^@/, "") || "Streamer")

  const submit = async (event: React.FormEvent) => {
    event.preventDefault()
    if (!channelId) return
    setPending(true)
    try {
      if (subscription) {
        await update({ guildId, subscriptionId: subscription._id, channelId, pingRoleId, template: template || null })
        toast.add({ title: "Saved", type: "success" })
      } else {
        const result = await add({
          guildId,
          url,
          channelId,
          pingRoleId: pingRoleId ?? undefined,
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
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogTrigger render={trigger} />
      <DialogContent>
        <form onSubmit={submit} className="flex flex-col gap-6">
          <DialogHeader>
            <DialogTitle>{subscription ? `Edit ${subscription.source?.displayName}` : "Add a channel"}</DialogTitle>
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
              <ChannelSelect id="stream-channel" value={channelId} onChange={setChannelId} />
              <FieldDescription>The bot needs Send Messages and Embed Links there.</FieldDescription>
            </Field>
            <Field>
              <FieldLabel htmlFor="stream-ping">Ping</FieldLabel>
              <PingRoleSelect id="stream-ping" value={pingRoleId} onChange={setPingRoleId} />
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
              {subscription ? "Save" : "Add"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}

function RemoveStream({ subscription }: { subscription: Subscription }) {
  const { guildId } = useGuild()
  const remove = useMutation(api.streams.remove)
  const name = subscription.source?.displayName ?? "this channel"
  return (
    <AlertDialog>
      <AlertDialogTrigger
        render={
          <Button variant="ghost" size="icon" aria-label={`Remove ${name}`}>
            <Icon icon={Delete02Icon} />
          </Button>
        }
      />
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>Stop alerts for {name}?</AlertDialogTitle>
          <AlertDialogDescription>You can add the channel again at any time.</AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel>Cancel</AlertDialogCancel>
          <AlertDialogAction
            variant="destructive"
            onClick={async () => {
              try {
                await remove({ guildId, subscriptionId: subscription._id })
                toast.add({ title: `Stopped alerts for ${name}`, type: "success" })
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
