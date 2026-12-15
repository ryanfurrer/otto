"use client"

import * as React from "react"
import { useAction, useMutation, useQuery } from "convex/react"
import { api } from "@repo/backend/convex/_generated/api"
import type { FunctionReturnType } from "convex/server"
import { HugeiconsIcon } from "@hugeicons/react"
import { Add01Icon, Delete02Icon, LiveStreaming01Icon, PencilEdit01Icon } from "@hugeicons/core-free-icons"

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

const DEFAULT_TEMPLATE = "**{streamer}** is live on Twitch! {url}"

export default function StreamsPage() {
  const { guildId, channelName, roleName } = useGuild()
  const subs = useQuery(api.streams.list, { guildId })

  return (
    <div className="flex max-w-3xl flex-col gap-6">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <p className="max-w-prose text-sm text-muted-foreground">
          Post an alert when a Twitch channel goes live. Twitch notifies the bot directly, so alerts
          arrive within seconds.
        </p>
        <StreamDialog
          trigger={
            <Button>
              <HugeiconsIcon icon={Add01Icon} data-icon="inline-start" />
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
              <HugeiconsIcon icon={LiveStreaming01Icon} />
            </EmptyMedia>
            <EmptyTitle>No live alerts</EmptyTitle>
            <EmptyDescription>Add a Twitch channel to get notified when it goes live.</EmptyDescription>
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
                  {sub.source?.isLive && <Badge variant="destructive">Live</Badge>}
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
                      <HugeiconsIcon icon={PencilEdit01Icon} />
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

function preview(template: string, streamer: string) {
  return template
    .replaceAll("{streamer}", streamer)
    .replaceAll("{title}", "Late night ranked grind")
    .replaceAll("{game}", "Some Game")
    .replaceAll("{url}", `https://twitch.tv/${streamer.toLowerCase()}`)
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

  const streamerName = subscription?.source?.displayName ?? (url.split("/").filter(Boolean).pop() || "Streamer")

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
        toast.add({ title: `Following ${result.displayName}`, type: "success" })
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
            <DialogTitle>{subscription ? `Edit ${subscription.source?.displayName}` : "Add a Twitch channel"}</DialogTitle>
            <DialogDescription>An alert is posted each time the channel goes live.</DialogDescription>
          </DialogHeader>
          <FieldGroup>
            {!subscription && (
              <Field>
                <FieldLabel htmlFor="stream-url">Twitch channel</FieldLabel>
                <Input
                  id="stream-url"
                  required
                  value={url}
                  onChange={(e) => setUrl(e.target.value)}
                  placeholder="https://twitch.tv/name"
                />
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
                maxLength={500}
                value={template}
                onChange={(e) => setTemplate(e.target.value)}
                placeholder={DEFAULT_TEMPLATE}
              />
              <FieldDescription>
                Use {"{streamer}"}, {"{title}"}, {"{game}"} and {"{url}"}. Preview:{" "}
                {preview(template || DEFAULT_TEMPLATE, streamerName)}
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
            <HugeiconsIcon icon={Delete02Icon} />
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
