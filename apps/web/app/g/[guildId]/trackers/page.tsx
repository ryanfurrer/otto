"use client"

import * as React from "react"
import Link from "next/link"
import { useRouter } from "next/navigation"
import { useMutation, useQuery } from "convex/react"
import { api } from "@repo/backend/convex/_generated/api"
import { Icon } from "@/components/ui/icon"
import { TEXT_LINK } from "@/components/app/links"
import { Add01Icon, Alert02Icon, ArrowRight01Icon, TallyFiveIcon } from "@hugeicons/core-free-icons"

import { CopyLeaderboardLink } from "@/components/app/copy-leaderboard-link"
import { ROW_ACTIONS_BELOW_ON_PHONES } from "@/components/app/row-actions"
import { EmojiField, EmojiGlyph } from "@/components/app/emoji"
import { trackerLabel, usesText } from "@/components/app/leaderboard-view"
import { matchText } from "@repo/backend/convex/lib/pattern"
import { EMPTY_MATCH, matchChanges, MatchFields, matchProblem } from "@/components/app/trackers/match-fields"
import { useGuild } from "@/components/app/guild-context"
import { usePostProblemText } from "@/components/app/post-problems"
import { atLimit, ListLimitFooter } from "@/components/app/list-limit"
import { JobStatus, type Tracker } from "@/components/app/trackers/backfill"
import { UnreadableChannels } from "@/components/app/trackers/fields"
import { VoiceSeatPicker, type VoiceSeat } from "@/components/app/pickers"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { ChoiceCards } from "@/components/ui/choice-cards"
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
import { Item, ItemActions, ItemContent, ItemDescription, ItemGroup, ItemMedia, ItemTitle } from "@/components/ui/item"
import { Skeleton } from "@/components/ui/skeleton"
import { Spinner } from "@/components/ui/spinner"
import { Switch } from "@/components/ui/switch"
import { toast } from "@/components/ui/toast"
import { track } from "@/lib/analytics"
import { errorMessage } from "@/lib/errors"
import { useNewFromUrl } from "@/lib/open-from-url"
import { useControlledOpen } from "@/lib/use-controlled-open"

export default function TrackersPage() {
  const { guildId, roleName, channelName } = useGuild()
  const trackers = useQuery(api.trackers.list, { guildId })
  const jobs = useQuery(api.backfill.latest, { guildId })
  const settings = useQuery(api.guilds.getSettings, { guildId })
  const limits = useQuery(api.guilds.listLimits, { guildId })
  const postProblem = usePostProblemText("announcements")
  const update = useMutation(api.trackers.update)
  const full = !!trackers && atLimit(trackers.length, limits?.trackers)
  const [newOpen, setNewOpen] = useNewFromUrl()
  // Asked for a new one (from the command palette) at the limit: don't open it later by surprise.
  if (newOpen && full) setNewOpen(false)

  const toggle = async (tracker: Tracker, enabled: boolean) => {
    try {
      await update({ guildId, trackerId: tracker._id, enabled })
      track("tracker_toggled", { on: enabled })
    } catch (error) {
      toast.add({ title: "Couldn't update", description: errorMessage(error), type: "error" })
    }
  }

  return (
    <div className="flex max-w-3xl flex-col gap-6">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div className="flex max-w-prose flex-col gap-1 text-sm text-muted-foreground">
          <p>
            Trackers decide what gets counted. <span className="text-foreground">Reaction trackers</span> give a
            message&apos;s author a point for each person who reacts with their emoji.{" "}
            <span className="text-foreground">Phrase trackers</span> give a point for each message that says their
            phrase. <span className="text-foreground">Emoji use trackers</span> give a point for each message that
            uses their emoji, to whoever sent it. <span className="text-foreground">Soundboard trackers</span> give a
            point for each soundboard sound someone plays in voice.
          </p>
          <p>
            Otto only counts in channels it can see. Discord doesn&apos;t tell Otto about channels hidden from it, so
            they don&apos;t show up anywhere here.
          </p>
          <p>
            See who&apos;s winning on{" "}
            <Link href={`/g/${guildId}/leaderboards`} className={TEXT_LINK}>
              Leaderboards
            </Link>
            .
          </p>
        </div>
        <NewTrackerDialog
          open={newOpen}
          onOpenChange={setNewOpen}
          trigger={
            <Button disabled={full}>
              <Icon icon={Add01Icon} data-icon="inline-start" />
              New tracker
            </Button>
          }
        />
      </div>

      {trackers !== undefined && trackers.length > 0 && <UnreadableChannels />}

      {trackers === undefined ? (
        <div className="flex flex-col gap-3">
          <Skeleton className="h-20" />
          <Skeleton className="h-20" />
        </div>
      ) : trackers.length === 0 ? (
        <Empty className="border">
          <EmptyHeader>
            <EmptyMedia variant="icon">
              <Icon icon={TallyFiveIcon} />
            </EmptyMedia>
            <EmptyTitle>No trackers</EmptyTitle>
            <EmptyDescription>Create one to start counting reactions, phrases, emoji or soundboard sounds.</EmptyDescription>
          </EmptyHeader>
          <EmptyContent>
            <NewTrackerDialog trigger={<Button>New tracker</Button>} />
          </EmptyContent>
        </Empty>
      ) : (
        <>
          <ItemGroup>
            {trackers.map((tracker) => {
              const href = `/g/${guildId}/trackers/${encodeURIComponent(tracker.key)}`
              return (
                <Item key={tracker._id} variant="outline">
                  <ItemMedia>
                    <EmojiGlyph display={tracker.emojiDisplay} imageUrl={tracker.emojiImageUrl} className="size-5" />
                  </ItemMedia>
                  <ItemContent>
                    <ItemTitle>
                      <Link href={href} className="hover:underline hover:underline-offset-4">
                        {tracker.name}
                      </Link>
                      <Badge variant="secondary" className="font-mono">
                        /{tracker.key}
                      </Badge>
                      {!tracker.enabled && <Badge variant="outline">Off</Badge>}
                    </ItemTitle>
                    {tracker.description && <p className="text-sm">{tracker.description}</p>}
                    <ItemDescription>
                      {tracker.kind === "phrase"
                        ? `Counts messages that ${matchText(tracker)}`
                        : tracker.kind === "emojiUse"
                          ? `Counts ${usesText(tracker)}${tracker.countReactions ? ", and reactions" : ""}`
                          : tracker.kind === "soundboard"
                            ? tracker.sounds.length
                              ? `Counts plays of ${tracker.sounds.map((s) => s.name).join(", ")}`
                              : "Counts every soundboard sound played"
                          : tracker.access === "everyone"
                          ? "Anyone can react"
                            : tracker.roleIds.length
                              ? `Managers and ${tracker.roleIds.map(roleName).join(", ")}`
                              : "Bot managers only"}
                      {tracker.channelMode !== "all" && (
                        <>
                          . {tracker.channelMode === "only" ? "Only in" : "Everywhere except"}{" "}
                          {tracker.channelIds.map(channelName).join(", ")}
                        </>
                      )}
                      {tracker.announce && <>. Announces in {channelName(tracker.announce.channelId)}</>}
                    </ItemDescription>
                    {tracker.announceError && (
                      <p className="flex items-start gap-1.5 text-sm text-warning">
                        <Icon icon={Alert02Icon} className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
                        {postProblem(tracker.announce?.channelId) ?? tracker.announceError}
                      </p>
                    )}
                    <JobStatus job={jobs?.find((j) => j.trackerId === tracker._id)} />
                  </ItemContent>
                  <ItemActions className={ROW_ACTIONS_BELOW_ON_PHONES}>
                    {settings && (
                      <CopyLeaderboardLink
                        guildId={guildId}
                        guildName={settings.name}
                        visibility={settings.leaderboardVisibility}
                        canManage
                        tracker={tracker.key}
                      />
                    )}
                    <Switch
                      checked={tracker.enabled}
                      onCheckedChange={(checked) => void toggle(tracker, checked)}
                      aria-label={tracker.name}
                    />
                    <Button variant="outline" render={<Link href={href} />}>
                      Manage
                      <Icon icon={ArrowRight01Icon} data-icon="inline-end" />
                    </Button>
                  </ItemActions>
                </Item>
              )
            })}
          </ItemGroup>
          <ListLimitFooter count={trackers.length} max={limits?.trackers} things="trackers" />
        </>
      )}
    </div>
  )
}

/** Just what a tracker needs to exist. Everything else is set up on its page. */
function NewTrackerDialog({
  trigger,
  ...control
}: {
  trigger: React.ReactElement
  open?: boolean
  onOpenChange?: (open: boolean) => void
}) {
  const { guildId } = useGuild()
  const router = useRouter()
  const create = useMutation(api.trackers.create)
  const [open, setOpen] = useControlledOpen(control)
  const [pending, setPending] = React.useState(false)
  const empty = {
    kind: "reaction" as Tracker["kind"],
    name: "",
    emoji: "",
    match: EMPTY_MATCH,
    voiceSeat: null as VoiceSeat | null,
  }
  const [form, setForm] = React.useState(empty)

  // Start blank each time the dialog opens, however it was opened.
  const [filledFor, setFilledFor] = React.useState(false)
  if (open !== filledFor) {
    setFilledFor(open)
    if (open) setForm(empty)
  }
  const isPhrase = form.kind === "phrase"
  const isSound = form.kind === "soundboard"

  const submit = async (event: React.FormEvent) => {
    event.preventDefault()
    setPending(true)
    try {
      const created = await create({
        guildId,
        kind: form.kind,
        name: form.name,
        emoji: form.emoji,
        ...(isPhrase ? matchChanges(form.match) : {}),
        ...(isSound && form.voiceSeat ? { voiceSeat: form.voiceSeat } : {}),
      })
      track("tracker_created", { kind: form.kind })
      toast.add({ title: `Created ${trackerLabel(created)}`, type: "success" })
      setOpen(false)
      router.push(`/g/${guildId}/trackers/${encodeURIComponent(created.key)}`)
    } catch (error) {
      toast.add({ title: "Couldn't create", description: errorMessage(error), type: "error" })
    } finally {
      setPending(false)
    }
  }

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger render={trigger} />
      <DialogContent>
        <form onSubmit={submit} className="flex flex-col gap-6">
          <DialogHeader>
            <DialogTitle>New tracker</DialogTitle>
            <DialogDescription>
              Pick what it counts and give it a name. You can set up who counts, channels and announcements next.
            </DialogDescription>
          </DialogHeader>
          <FieldGroup>
            <Field>
              <FieldLabel>Count</FieldLabel>
              <ChoiceCards
                aria-label="Count"
                value={form.kind}
                onValueChange={(kind) =>
                  setForm({
                    ...form,
                    kind,
                    emoji: form.emoji || (kind === "phrase" ? "💬" : kind === "soundboard" ? "🔊" : ""),
                  })
                }
                options={[
                  {
                    value: "reaction",
                    label: "Emoji reactions",
                    description: "Members earn a point when someone reacts to their message with its emoji.",
                  },
                  {
                    value: "phrase",
                    label: "A phrase",
                    description: "Members earn a point for each message that says it, or matches a pattern.",
                  },
                  {
                    value: "emojiUse",
                    label: "Emoji use",
                    description: "Members earn a point for each message where they use its emoji. Shows who uses it most.",
                  },
                  {
                    value: "soundboard",
                    label: "Soundboard sounds",
                    description:
                      "Members earn a point for each soundboard sound they play in voice. Otto joins a voice channel to hear them.",
                  },
                ]}
              />
            </Field>
            <div className="grid gap-4 sm:grid-cols-[1fr_9rem]">
              <Field>
                <FieldLabel htmlFor="new-tracker-name">Name</FieldLabel>
                <Input
                  id="new-tracker-name"
                  required
                  maxLength={32}
                  value={form.name}
                  onChange={(e) => setForm({ ...form, name: e.target.value })}
                  placeholder={
                    isPhrase ? "Ayo WTF" : form.kind === "emojiUse" ? "Skull" : form.kind === "soundboard" ? "DJ" : "Kudos"
                  }
                />
              </Field>
              <Field>
                <FieldLabel htmlFor="new-tracker-emoji">Emoji</FieldLabel>
                <EmojiField
                  id="new-tracker-emoji"
                  value={form.emoji}
                  onChange={(emoji) => setForm({ ...form, emoji })}
                />
              </Field>
            </div>
            {isSound && (
              <Field>
                <FieldLabel htmlFor="new-tracker-voice">Where Otto sits</FieldLabel>
                <VoiceSeatPicker
                  id="new-tracker-voice"
                  value={form.voiceSeat}
                  onChange={(voiceSeat) => setForm({ ...form, voiceSeat })}
                />
                <FieldDescription>Otto joins it muted and deafened while people are there.</FieldDescription>
              </Field>
            )}
            {isPhrase && (
              <MatchFields
                idPrefix="new-tracker"
                value={form.match}
                onChange={(match) => setForm({ ...form, match })}
              />
            )}
          </FieldGroup>
          <DialogFooter>
            <Button
              type="submit"
              disabled={
                pending ||
                !form.name.trim() ||
                !form.emoji.trim() ||
                (isPhrase && matchProblem(form.match) !== null) ||
                (isSound && !form.voiceSeat)
              }
            >
              {pending && <Spinner data-icon="inline-start" />}
              Create and set up
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}
