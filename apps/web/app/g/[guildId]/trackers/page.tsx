"use client"

import * as React from "react"
import { useMutation, useQuery } from "convex/react"
import { api } from "@repo/backend/convex/_generated/api"
import type { Id } from "@repo/backend/convex/_generated/dataModel"
import type { FunctionReturnType } from "convex/server"
import { HugeiconsIcon } from "@hugeicons/react"
import { Add01Icon, Award01Icon, Delete02Icon, PencilEdit01Icon } from "@hugeicons/core-free-icons"

import { EmojiField, EmojiGlyph } from "@/components/app/emoji"
import { trackerLabel } from "@/components/app/leaderboard-view"
import { useGuild } from "@/components/app/guild-context"
import { RolePicker } from "@/components/app/pickers"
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
import {
  Field,
  FieldContent,
  FieldDescription,
  FieldGroup,
  FieldLabel,
} from "@/components/ui/field"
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
import { Switch } from "@/components/ui/switch"
import { toast } from "@/components/ui/toast"
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group"
import { errorMessage } from "@/lib/errors"

type Tracker = FunctionReturnType<typeof api.trackers.list>[number]

export default function TrackersPage() {
  const { guildId, roleName } = useGuild()
  const trackers = useQuery(api.trackers.list, { guildId })
  const update = useMutation(api.trackers.update)

  const toggle = async (tracker: Tracker, enabled: boolean) => {
    try {
      await update({ guildId, trackerId: tracker._id, enabled })
    } catch (error) {
      toast.add({ title: "Couldn't update", description: errorMessage(error), type: "error" })
    }
  }

  return (
    <div className="flex max-w-3xl flex-col gap-6">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <p className="max-w-prose text-sm text-muted-foreground">
          A tracker counts one emoji reaction per person per message, credited to the message&apos;s author.
          Removing the reaction removes the point.
        </p>
        <TrackerDialog
          trigger={
            <Button>
              <HugeiconsIcon icon={Add01Icon} data-icon="inline-start" />
              New tracker
            </Button>
          }
        />
      </div>

      {trackers === undefined ? (
        <div className="flex flex-col gap-3">
          <Skeleton className="h-20" />
          <Skeleton className="h-20" />
        </div>
      ) : trackers.length === 0 ? (
        <Empty className="border">
          <EmptyHeader>
            <EmptyMedia variant="icon">
              <HugeiconsIcon icon={Award01Icon} />
            </EmptyMedia>
            <EmptyTitle>No trackers</EmptyTitle>
            <EmptyDescription>Create one to start counting reactions.</EmptyDescription>
          </EmptyHeader>
          <EmptyContent>
            <TrackerDialog trigger={<Button>New tracker</Button>} />
          </EmptyContent>
        </Empty>
      ) : (
        <ItemGroup>
          {trackers.map((tracker) => (
            <Item key={tracker._id} variant="outline">
              <ItemMedia>
                <EmojiGlyph display={tracker.emojiDisplay} imageUrl={tracker.emojiImageUrl} />
              </ItemMedia>
              <ItemContent>
                <ItemTitle>
                  {tracker.name}
                  <Badge variant="secondary" className="font-mono">/{tracker.key}</Badge>
                  {tracker.allowSelf && <Badge variant="outline">Self-reactions count</Badge>}
                  {!tracker.enabled && <Badge variant="outline">Off</Badge>}
                </ItemTitle>
                <ItemDescription>
                  {tracker.access === "everyone"
                    ? "Anyone can react"
                    : tracker.roleIds.length
                      ? `Managers and ${tracker.roleIds.map(roleName).join(", ")}`
                      : "Bot managers only"}
                </ItemDescription>
              </ItemContent>
              <ItemActions>
                <Switch
                  checked={tracker.enabled}
                  onCheckedChange={(checked) => void toggle(tracker, checked)}
                  aria-label={`${tracker.name} enabled`}
                />
                <TrackerDialog
                  tracker={tracker}
                  trigger={
                    <Button variant="ghost" size="icon" aria-label={`Edit ${tracker.name}`}>
                      <HugeiconsIcon icon={PencilEdit01Icon} />
                    </Button>
                  }
                />
                <DeleteTracker tracker={tracker} />
              </ItemActions>
            </Item>
          ))}
        </ItemGroup>
      )}
    </div>
  )
}

function TrackerDialog({ tracker, trigger }: { tracker?: Tracker; trigger: React.ReactElement }) {
  const { guildId } = useGuild()
  const create = useMutation(api.trackers.create)
  const update = useMutation(api.trackers.update)
  const [open, setOpen] = React.useState(false)
  const [pending, setPending] = React.useState(false)
  const [form, setForm] = React.useState(() => initialForm(tracker))

  const submit = async (event: React.FormEvent) => {
    event.preventDefault()
    setPending(true)
    try {
      if (tracker) {
        await update({ guildId, trackerId: tracker._id, ...form })
        toast.add({ title: `Saved ${trackerLabel({ name: form.name, emojiDisplay: form.emoji })}`, type: "success" })
      } else {
        await create({ guildId, ...form })
        toast.add({ title: `Created ${trackerLabel({ name: form.name, emojiDisplay: form.emoji })}`, type: "success" })
      }
      setOpen(false)
    } catch (error) {
      toast.add({ title: "Couldn't save", description: errorMessage(error), type: "error" })
    } finally {
      setPending(false)
    }
  }

  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        if (next) setForm(initialForm(tracker))
        setOpen(next)
      }}
    >
      <DialogTrigger render={trigger} />
      <DialogContent>
        <form onSubmit={submit} className="flex flex-col gap-6">
          <DialogHeader>
            <DialogTitle>{tracker ? `Edit ${trackerLabel(tracker)}` : "New tracker"}</DialogTitle>
            <DialogDescription>
              Members earn a point when someone reacts to their message with this emoji.
            </DialogDescription>
          </DialogHeader>
          <FieldGroup>
            <Field>
              <FieldLabel htmlFor="tracker-name">Name</FieldLabel>
              <Input
                id="tracker-name"
                required
                maxLength={32}
                value={form.name}
                onChange={(e) => setForm({ ...form, name: e.target.value })}
                placeholder="Kudos"
              />
            </Field>
            <Field>
              <FieldLabel htmlFor="tracker-emoji">Emoji</FieldLabel>
              <EmojiField id="tracker-emoji" value={form.emoji} onChange={(emoji) => setForm({ ...form, emoji })} />
            </Field>
            <Field>
              <FieldLabel>Who can react</FieldLabel>
              <ToggleGroup
                variant="outline"
                value={[form.access]}
                onValueChange={(value) => {
                  const access = value[0] as "everyone" | "roles" | undefined
                  if (access) setForm({ ...form, access })
                }}
              >
                <ToggleGroupItem value="everyone">Everyone</ToggleGroupItem>
                <ToggleGroupItem value="roles">Managers + roles</ToggleGroupItem>
              </ToggleGroup>
            </Field>
            {form.access === "roles" && (
              <Field>
                <FieldLabel htmlFor="tracker-roles">Allowed roles</FieldLabel>
                <RolePicker id="tracker-roles" value={form.roleIds} onChange={(roleIds) => setForm({ ...form, roleIds })} />
                <FieldDescription>Bot managers can always use it. Leave empty for managers only.</FieldDescription>
              </Field>
            )}
            <Field orientation="horizontal">
              <FieldContent>
                <FieldLabel htmlFor="tracker-self">Count self-reactions</FieldLabel>
                <FieldDescription>Reacting to your own message gives you a point.</FieldDescription>
              </FieldContent>
              <Switch
                id="tracker-self"
                checked={form.allowSelf}
                onCheckedChange={(allowSelf) => setForm({ ...form, allowSelf })}
              />
            </Field>
          </FieldGroup>
          <DialogFooter>
            <Button type="submit" disabled={pending || !form.name.trim() || !form.emoji.trim()}>
              {pending && <Spinner data-icon="inline-start" />}
              {tracker ? "Save" : "Create"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}

function initialForm(tracker?: Tracker) {
  return {
    name: tracker?.name ?? "",
    emoji: tracker?.emojiDisplay ?? "",
    access: (tracker?.access ?? "everyone") as "everyone" | "roles",
    roleIds: tracker?.roleIds ?? [],
    allowSelf: tracker?.allowSelf ?? false,
  }
}

function DeleteTracker({ tracker }: { tracker: Tracker }) {
  const { guildId } = useGuild()
  const remove = useMutation(api.trackers.remove)
  return (
    <AlertDialog>
      <AlertDialogTrigger
        render={
          <Button variant="ghost" size="icon" aria-label={`Delete ${tracker.name}`}>
            <HugeiconsIcon icon={Delete02Icon} />
          </Button>
        }
      />
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>Delete {trackerLabel(tracker)}?</AlertDialogTitle>
          <AlertDialogDescription>
            This deletes the tracker and every count on its leaderboards. It can&apos;t be undone.
            To pause counting instead, turn it off.
          </AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel>Cancel</AlertDialogCancel>
          <AlertDialogAction
            variant="destructive"
            onClick={async () => {
              try {
                await remove({ guildId, trackerId: tracker._id as Id<"trackers"> })
                toast.add({ title: `Deleted ${trackerLabel(tracker)}`, type: "success" })
              } catch (error) {
                toast.add({ title: "Couldn't delete", description: errorMessage(error), type: "error" })
              }
            }}
          >
            Delete
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  )
}
