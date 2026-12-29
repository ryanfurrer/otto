"use client"

import * as React from "react"
import Link from "next/link"
import { useParams, useRouter } from "next/navigation"
import { useAction, useMutation, useQuery } from "convex/react"
import { api } from "@repo/backend/convex/_generated/api"
import { countsInChannel } from "@repo/backend/convex/lib/channels"
import {
  DEFAULT_PILE_ON_RESCIND_TEMPLATE,
  DEFAULT_PILE_ON_TEMPLATE,
  DEFAULT_RESCIND_TEMPLATE,
  defaultAnnounceTemplate,
} from "@repo/backend/convex/lib/announce"
import { DESCRIPTION_MAX, MAX_EMOJIS } from "@repo/backend/convex/lib/trackerLists"
import { Icon } from "@/components/ui/icon"
import { AiMagicIcon, Alert02Icon, Delete02Icon, TallyFiveIcon } from "@hugeicons/core-free-icons"

import { CopyLeaderboardLink } from "@/components/app/copy-leaderboard-link"
import { SECTION_SCROLL_MARGIN, SectionNavLayout } from "@/components/app/section-nav"
import { FIELD_ACTION_BELOW_ON_PHONES } from "@/components/app/row-actions"
import { EmojiField, EmojiGlyph, EmojiListField } from "@/components/app/emoji"
import { BackLink, TEXT_LINK } from "@/components/app/links"
import { DangerZone } from "@/components/app/danger-zone"
import { useGuild } from "@/components/app/guild-context"
import { countedText, EmojiBreakdown, reactionsText, trackerLabel } from "@/components/app/leaderboard-view"
import { RolePicker, SoundPicker, VoiceSeatPicker, type SoundOption } from "@/components/app/pickers"
import { PostProblemHint, usePostProblemText } from "@/components/app/post-problems"
import { BackfillDialog, JobStatus, type Tracker } from "@/components/app/trackers/backfill"
import {
  AnnounceEditor,
  ChannelFilterField,
  TrackerAccessField,
  UnreadableChannels,
  type AnnounceDraft,
} from "@/components/app/trackers/fields"
import { matchChanges, matchDraft, MatchFields, matchProblem, savedMatch } from "@/components/app/trackers/match-fields"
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
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert"
import { Badge } from "@/components/ui/badge"
import { ChoiceCards } from "@/components/ui/choice-cards"
import { Button } from "@/components/ui/button"
import { Card, CardAction, CardContent, CardDescription, CardFooter, CardHeader, CardTitle } from "@/components/ui/card"
import { Empty, EmptyContent, EmptyDescription, EmptyHeader, EmptyMedia, EmptyTitle } from "@/components/ui/empty"
import { Field, FieldContent, FieldDescription, FieldGroup, FieldLabel } from "@/components/ui/field"
import { Input } from "@/components/ui/input"
import { Skeleton } from "@/components/ui/skeleton"
import { Spinner } from "@/components/ui/spinner"
import { Switch } from "@/components/ui/switch"
import { Textarea } from "@/components/ui/textarea"
import { toast } from "@/components/ui/toast"
import { track } from "@/lib/analytics"
import { shownEmojiTotals } from "@/lib/emoji-totals"
import { errorMessage } from "@/lib/errors"
import { useDraft } from "@/lib/use-draft"
import { useScrollToHash } from "@/lib/use-scroll-to-hash"
import { SaveFooter } from "@/components/app/save-footer"
import { cn } from "@/lib/utils"

type Update = Omit<Parameters<ReturnType<typeof useMutation<typeof api.trackers.update>>>[0], "guildId" | "trackerId">

/**
 * Fills the description with a suggestion from Claude, from the form as it is
 * now. Clicking again gives a different one. Nothing saves until they press Save.
 * Same as /tracker describe in Discord.
 */
function WriteWithAI({
  tracker,
  draft,
  onWritten,
}: {
  tracker: Tracker
  draft: { name: string; description: string; emoji: string; emojis: string[]; phrases: string[]; pattern: string }
  onWritten: (description: string) => void
}) {
  const { guildId } = useGuild()
  const write = useAction(api.aiHelpers.trackerDescription)
  const [pending, setPending] = React.useState(false)
  const isPhrase = tracker.kind === "phrase"
  const isSound = tracker.kind === "soundboard"
  const ready =
    draft.name.trim() && (isPhrase ? draft.phrases.length > 0 || !!draft.pattern : isSound || draft.emojis.length > 0)

  return (
    <Button
      type="button"
      variant="ghost"
      size="xs"
      disabled={pending || !ready}
      onClick={async () => {
        setPending(true)
        try {
          const { description } = await write({
            guildId,
            name: draft.name,
            kind: tracker.kind,
            emojis: isPhrase || isSound ? [draft.emoji] : draft.emojis,
            // Soundboard trackers: the names of the sounds it counts (none = every sound).
            phrases: isPhrase ? draft.phrases : isSound ? tracker.sounds.map((s) => s.name) : [],
            pattern: isPhrase && draft.pattern ? draft.pattern : undefined,
            current: draft.description || undefined,
          })
          track("tracker_description_generated")
          onWritten(description)
        } catch (error) {
          toast.add({ title: "Couldn't write one", description: errorMessage(error), type: "error" })
        } finally {
          setPending(false)
        }
      }}
    >
      {pending ? <Spinner data-icon="inline-start" /> : <Icon icon={AiMagicIcon} data-icon="inline-start" />}
      {draft.description ? "Try another" : "Write with AI"}
    </Button>
  )
}

/** One tracker's settings, a card per topic. Each card saves on its own. */
export default function TrackerPage() {
  const { guildId } = useGuild()
  const { trackerKey } = useParams<{ trackerKey: string }>()
  const router = useRouter()
  const trackers = useQuery(api.trackers.list, { guildId })
  const jobs = useQuery(api.backfill.latest, { guildId })
  const base = `/g/${guildId}/trackers`

  // Renaming changes the key (and so the URL). Keep following the same tracker.
  const [lastId, setLastId] = React.useState<string | null>(null)
  const tracker =
    trackers?.find((t) => t.key === decodeURIComponent(trackerKey)) ?? trackers?.find((t) => t._id === lastId)
  if (tracker && tracker._id !== lastId) setLastId(tracker._id)
  const renamedTo = tracker && tracker.key !== decodeURIComponent(trackerKey) ? tracker.key : null
  React.useEffect(() => {
    if (renamedTo) router.replace(`${base}/${encodeURIComponent(renamedTo)}`, { scroll: false })
  }, [renamedTo, base, router])
  // Leaderboards links to #top-reactors.
  useScrollToHash(trackers !== undefined)

  if (trackers === undefined) {
    return (
      <div className="flex max-w-4xl flex-col gap-6">
        <Skeleton className="h-16" />
        <Skeleton className="h-64" />
      </div>
    )
  }
  if (!tracker) {
    return (
      <Empty className="max-w-3xl border">
        <EmptyHeader>
          <EmptyMedia variant="icon">
            <Icon icon={TallyFiveIcon} />
          </EmptyMedia>
          <EmptyTitle>Tracker not found</EmptyTitle>
          <EmptyDescription>It may have been deleted.</EmptyDescription>
        </EmptyHeader>
        <EmptyContent>
          <Button variant="outline" render={<Link href={base} />}>
            Back to trackers
          </Button>
        </EmptyContent>
      </Empty>
    )
  }

  // Who can react is about who gives points, so it's for reaction trackers only.
  const isReaction = tracker.kind === "reaction"
  // Announcements and past messages are about messages, which soundboard plays aren't.
  const announces = isReaction || tracker.kind === "emojiUse"
  const isSound = tracker.kind === "soundboard"
  const sections = [
    { id: "basics", label: "Basics" },
    ...(isSound
      ? [
          { id: "sounds", label: "Sounds" },
          { id: "voice", label: "Voice" },
        ]
      : []),
    ...(isReaction ? [{ id: "access", label: "Who can react" }] : []),
    { id: "channels", label: "Channels" },
    ...(announces ? [{ id: "announcements", label: "Announcements" }] : []),
    ...(announces ? [{ id: "top-reactors", label: "Top reactors" }] : []),
    ...(isSound ? [] : [{ id: "past-messages", label: "Past messages" }]),
    { id: "danger", label: "Danger zone" },
  ]
  const job = jobs?.find((j) => j.trackerId === tracker._id)
  const running = jobs?.some((j) => j.status === "running") ?? false

  return (
    <div className="flex max-w-4xl flex-col gap-6">
      <title>{`${trackerLabel(tracker)} tracker`}</title>
      <TrackerHeader tracker={tracker} running={running} />
      <SectionNavLayout sections={sections}>
        <BasicsCard tracker={tracker} />
        {isSound && <SoundsCard tracker={tracker} />}
        {isSound && <VoiceCard tracker={tracker} />}
        {isReaction && <AccessCard tracker={tracker} />}
        <ChannelsCard tracker={tracker} />
        {announces && <AnnounceCard tracker={tracker} />}
        {announces && <TopReactorsCard tracker={tracker} />}
        {!isSound && <PastMessagesCard tracker={tracker} running={running} job={job} />}
        <DangerCard tracker={tracker} />
      </SectionNavLayout>
    </div>
  )
}

function TrackerHeader({ tracker, running }: { tracker: Tracker; running: boolean }) {
  const { guildId } = useGuild()
  const update = useMutation(api.trackers.update)
  const summary = useQuery(api.trackers.summary, { guildId, trackerId: tracker._id })
  const settings = useQuery(api.guilds.getSettings, { guildId })
  const countFormat = new Intl.NumberFormat()
  // Trackers with more than one emoji also show each one's uses across everyone.
  const emojiTotals = summary?.total ? shownEmojiTotals(tracker.emojis.length, summary.emojis) : null
  // One person reacting with (or a message using) two of the emoji counts once in the total.
  const overlaps = emojiTotals && emojiTotals.reduce((sum, e) => sum + e.count, 0) > (summary?.total ?? 0)

  const toggle = async (enabled: boolean) => {
    try {
      await update({ guildId, trackerId: tracker._id, enabled })
      track("tracker_toggled", { on: enabled })
    } catch (error) {
      toast.add({ title: "Couldn't update", description: errorMessage(error), type: "error" })
    }
  }

  return (
    <div className="flex flex-col gap-4">
      <BackLink href={`/g/${guildId}/trackers`}>Trackers</BackLink>
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div className="flex min-w-0 items-center gap-3">
          <EmojiGlyph display={tracker.emojiDisplay} imageUrl={tracker.emojiImageUrl} className="size-9" />
          <div className="flex min-w-0 flex-col gap-1">
            <h2 className="flex flex-wrap items-center gap-2 text-xl font-medium">
              {tracker.name}
              <Badge variant="secondary" className="font-mono">
                /{tracker.key}
              </Badge>
              <Badge variant="outline">{KIND_LABELS[tracker.kind]}</Badge>
            </h2>
            <p className="text-sm text-pretty text-muted-foreground">
              {summary === undefined
                ? " "
                : summary.total === 0
                  ? "Nothing counted yet."
                  : `${countFormat.format(summary.total)} counted all-time, for ${countFormat.format(summary.people)} ${summary.people === 1 ? "person" : "people"}.`}
              {!tracker.enabled && " Counting is off."}
            </p>
            {emojiTotals && <EmojiBreakdown emojis={tracker.emojis} counts={emojiTotals} />}
            {overlaps && (
              <p className="text-xs text-pretty text-muted-foreground">
                {tracker.kind === "emojiUse"
                  ? "A message using more than one of these counts once in the total."
                  : "Someone reacting with more than one of these on a message counts once in the total."}
              </p>
            )}
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {settings && (
            <CopyLeaderboardLink
              guildId={guildId}
              guildName={settings.name}
              visibility={settings.leaderboardVisibility}
              canManage
              tracker={tracker.key}
              label="Copy leaderboard link"
            />
          )}
          {tracker.kind !== "soundboard" && <BackfillDialog tracker={tracker} running={running} variant="button" />}
          <label className="flex items-center gap-2 border px-3 py-1.5 text-sm">
            <Switch checked={tracker.enabled} onCheckedChange={(enabled) => void toggle(enabled)} />
            Counting
          </label>
        </div>
      </div>
    </div>
  )
}

const KIND_LABELS: Record<Tracker["kind"], string> = {
  reaction: "Emoji reactions",
  phrase: "Phrase",
  emojiUse: "Emoji use",
  soundboard: "Soundboard",
}

/** Saves a card's changes; shared by every card. */
function useSave(tracker: Tracker) {
  const { guildId } = useGuild()
  const update = useMutation(api.trackers.update)
  const [pending, setPending] = React.useState(false)
  const save = async (changes: Update) => {
    setPending(true)
    try {
      await update({ guildId, trackerId: tracker._id, ...changes })
      track("tracker_edited", { fields: Object.keys(changes).sort().join(",") })
      toast.add({ title: "Saved", type: "success" })
    } catch (error) {
      toast.add({ title: "Couldn't save", description: errorMessage(error), type: "error" })
    } finally {
      setPending(false)
    }
  }
  return { save, pending }
}

function BasicsCard({ tracker }: { tracker: Tracker }) {
  const isPhrase = tracker.kind === "phrase"
  const isUse = tracker.kind === "emojiUse"
  // Phrase and soundboard trackers show one emoji by their name; the others count a list of emoji.
  const oneEmoji = isPhrase || tracker.kind === "soundboard"
  const { draft, setDraft, dirty, reset } = useDraft({
    name: tracker.name,
    description: tracker.description ?? "",
    emoji: tracker.emojiDisplay,
    emojis: tracker.emojis.map((e) => e.emojiDisplay),
    match: matchDraft(tracker),
    countReactions: tracker.countReactions,
  })
  const { save, pending } = useSave(tracker)
  const invalid =
    !draft.name.trim() ||
    (isPhrase
      ? !draft.emoji.trim() || matchProblem(draft.match) !== null
      : oneEmoji
        ? !draft.emoji.trim()
        : draft.emojis.length === 0)

  return (
    <Card variant="plain" id="basics" className={SECTION_SCROLL_MARGIN}>
      <form
        onSubmit={(e) => {
          e.preventDefault()
          if (isPhrase) setDraft({ ...draft, match: savedMatch(draft.match) })
          void save(
            isPhrase
              ? { name: draft.name, description: draft.description, emoji: draft.emoji, ...matchChanges(draft.match) }
              : oneEmoji
                ? { name: draft.name, description: draft.description, emoji: draft.emoji }
                : isUse
                  ? {
                      name: draft.name,
                      description: draft.description,
                      emojis: draft.emojis,
                      countReactions: draft.countReactions,
                    }
                  : { name: draft.name, description: draft.description, emojis: draft.emojis }
          )
        }}
        className="flex flex-col gap-6"
      >
        <CardHeader>
          <CardTitle>Basics</CardTitle>
          <CardDescription>
            Its name is also its slash command: renaming {trackerLabel(tracker)} changes /{tracker.key} too.
          </CardDescription>
        </CardHeader>
        <CardContent>
          <FieldGroup>
            <div className={cn("grid gap-4", oneEmoji && "sm:grid-cols-[1fr_10rem]")}>
              <Field>
                <FieldLabel htmlFor="tracker-name">Name</FieldLabel>
                <Input
                  id="tracker-name"
                  required
                  maxLength={32}
                  value={draft.name}
                  onChange={(e) => setDraft({ ...draft, name: e.target.value })}
                />
              </Field>
              {oneEmoji && (
                <Field>
                  <FieldLabel htmlFor="tracker-emoji">Emoji</FieldLabel>
                  <EmojiField
                    id="tracker-emoji"
                    value={draft.emoji}
                    onChange={(emoji) => setDraft({ ...draft, emoji })}
                  />
                </Field>
              )}
            </div>
            <Field>
              <div className="flex items-center justify-between gap-2">
                <FieldLabel htmlFor="tracker-description">
                  Description <span className="font-normal text-muted-foreground">(optional)</span>
                </FieldLabel>
                <WriteWithAI
                  tracker={tracker}
                  draft={{
                    ...draft,
                    phrases: draft.match.phrases,
                    pattern: draft.match.pattern.trim(),
                  }}
                  onWritten={(description) => setDraft({ ...draft, description })}
                />
              </div>
              <Textarea
                id="tracker-description"
                maxLength={DESCRIPTION_MAX}
                value={draft.description}
                onChange={(e) => setDraft({ ...draft, description: e.target.value })}
                placeholder={
                  isPhrase
                    ? "Every time someone can't believe what they just read."
                    : isUse
                      ? "Who's dying of laughter the most."
                      : oneEmoji
                        ? "Who can't stop hitting the airhorn."
                        : "Thank someone for helping out."
                }
              />
              <FieldDescription>What it&apos;s for. Shown on its leaderboard, here and in Discord.</FieldDescription>
            </Field>
            {!oneEmoji && (
              <Field>
                <FieldLabel htmlFor="tracker-emoji">Emoji</FieldLabel>
                <EmojiListField
                  id="tracker-emoji"
                  value={draft.emojis}
                  max={MAX_EMOJIS}
                  onChange={(emojis) => setDraft({ ...draft, emojis })}
                />
                <FieldDescription>
                  {isUse
                    ? "A message that uses any of these gives its sender a point, once per message, however many it uses. The first is shown next to its name."
                    : "Reacting with any of these counts. Someone who uses two of them on the same message still counts once. The first is shown next to its name."}
                </FieldDescription>
              </Field>
            )}
            {isUse && (
              <Field orientation="horizontal">
                <FieldContent>
                  <FieldLabel htmlFor="tracker-count-reactions">Count reactions too</FieldLabel>
                  <FieldDescription>
                    Reacting to someone else&apos;s message with one of these also gives a point, once per message.
                  </FieldDescription>
                </FieldContent>
                <Switch
                  id="tracker-count-reactions"
                  checked={draft.countReactions}
                  onCheckedChange={(countReactions) => setDraft({ ...draft, countReactions })}
                />
              </Field>
            )}
            {isPhrase && (
              <MatchFields idPrefix="tracker" value={draft.match} onChange={(match) => setDraft({ ...draft, match })} />
            )}
          </FieldGroup>
        </CardContent>
        <SaveFooter dirty={dirty} pending={pending} onReset={reset} disabled={invalid} />
      </form>
    </Card>
  )
}

/** Soundboard trackers: which sounds count, and how Otto hears them. */
function SoundsCard({ tracker }: { tracker: Tracker }) {
  const { guildId } = useGuild()
  const list = useAction(api.soundboard.list)
  const [available, setAvailable] = React.useState<SoundOption[] | null>(null)
  const [loadError, setLoadError] = React.useState<string | null>(null)
  React.useEffect(() => {
    let current = true
    list({ guildId })
      .then((sounds) => current && setAvailable(sounds))
      .catch((error) => current && setLoadError(errorMessage(error)))
    return () => {
      current = false
    }
  }, [guildId, list])

  const { draft, setDraft, dirty, reset } = useDraft({
    mode: tracker.sounds.length > 0 ? ("only" as const) : ("all" as const),
    ids: tracker.sounds.map((s) => s.id),
  })
  const { save, pending } = useSave(tracker)
  // Saved sounds stay listed, with their names, even if the server has since deleted them.
  const options: SoundOption[] = [
    ...(available ?? []),
    ...tracker.sounds.filter((s) => !available?.some((a) => a.id === s.id)).map((s) => ({ ...s, server: true })),
  ]

  return (
    <Card variant="plain" id="sounds" className={SECTION_SCROLL_MARGIN}>
      <form
        onSubmit={(e) => {
          e.preventDefault()
          const sounds =
            draft.mode === "all"
              ? []
              : draft.ids.flatMap((id) => {
                  const sound = options.find((o) => o.id === id)
                  return sound ? [{ id, name: sound.name, ...(sound.emoji ? { emoji: sound.emoji } : {}) }] : []
                })
          void save({ sounds })
        }}
        className="flex flex-col gap-6"
      >
        <CardHeader>
          <CardTitle>Sounds</CardTitle>
          <CardDescription>Which soundboard sounds count. Every play counts for whoever played it.</CardDescription>
        </CardHeader>
        <CardContent>
          <FieldGroup>
            <Field>
              <ChoiceCards
                aria-label="Sounds"
                value={draft.mode}
                onValueChange={(mode) => setDraft({ ...draft, mode })}
                options={[
                  {
                    value: "all",
                    label: "Every sound",
                    description: "Your server's sounds, Discord's own, and sounds people bring from other servers.",
                  },
                  {
                    value: "only",
                    label: "Only these",
                    description: "Just the sounds you pick.",
                    reveal: (
                      <>
                        <SoundPicker
                          id="tracker-sounds"
                          aria-label="Sounds"
                          sounds={options}
                          loading={available === null && loadError === null}
                          value={draft.ids}
                          onChange={(ids) => setDraft({ ...draft, ids })}
                        />
                        {loadError ? (
                          <p className="text-sm text-pretty text-warning">{loadError}</p>
                        ) : (
                          <FieldDescription>Your server&apos;s sounds come first, then Discord&apos;s.</FieldDescription>
                        )}
                      </>
                    ),
                  },
                ]}
              />
            </Field>
          </FieldGroup>
        </CardContent>
        <SaveFooter
          dirty={dirty}
          pending={pending}
          onReset={reset}
          disabled={draft.mode === "only" && draft.ids.length === 0}
        />
      </form>
    </Card>
  )
}

/** Soundboard trackers: the voice channel Otto sits in to hear sounds, or the busiest one. */
function VoiceCard({ tracker }: { tracker: Tracker }) {
  const { resources, channelName } = useGuild()
  const { draft, setDraft, dirty, reset } = useDraft({ seat: tracker.voiceSeat })
  const { save, pending } = useSave(tracker)
  const seat = draft.seat
  // A picked channel this tracker's Channels setting leaves out: Otto would sit there and count nothing.
  const picked = seat && seat !== "busiest" ? resources?.allChannels.find((c) => c.id === seat.channelId) : undefined
  const leftOut =
    picked && !countsInChannel(tracker, picked.parentId ? [picked.id, picked.parentId] : [picked.id])

  return (
    <Card variant="plain" id="voice" className={SECTION_SCROLL_MARGIN}>
      <form
        onSubmit={(e) => {
          e.preventDefault()
          if (seat) void save({ voiceSeat: seat })
        }}
        className="flex flex-col gap-6"
      >
        <CardHeader>
          <CardTitle>Voice</CardTitle>
          <CardDescription>
            Where Otto sits to hear sounds. Discord only tells Otto about sounds played in the voice channel it&apos;s
            in.
          </CardDescription>
        </CardHeader>
        <CardContent>
          <FieldGroup>
            <Field>
              <FieldLabel htmlFor="tracker-voice">Where Otto sits</FieldLabel>
              <VoiceSeatPicker
                id="tracker-voice"
                value={seat}
                onChange={(next) => setDraft({ seat: next })}
              />
              {leftOut ? (
                <p className="text-sm text-pretty text-warning">
                  This tracker&apos;s Channels setting leaves out {channelName(picked.id)}, so sounds played there
                  won&apos;t count.
                </p>
              ) : (
                <FieldDescription>
                  {seat === "busiest"
                    ? "Otto joins the busiest voice channel this tracker counts in."
                    : "Otto joins this voice channel."}
                </FieldDescription>
              )}
            </Field>
            <FieldDescription>
              Otto joins muted and deafened while people are there, stays while anyone is, and leaves when everyone
              has. It can only be in one voice channel at a time, so sounds played in other voice channels, or while
              Otto is offline, aren&apos;t counted. Discord keeps no history of past ones. Otto needs View Channel and
              Connect in the channel.
            </FieldDescription>
          </FieldGroup>
        </CardContent>
        <SaveFooter dirty={dirty} pending={pending} onReset={reset} disabled={!seat} />
      </form>
    </Card>
  )
}

function AccessCard({ tracker }: { tracker: Tracker }) {
  const { draft, setDraft, dirty, reset } = useDraft({
    access: tracker.access,
    roleIds: tracker.roleIds,
    allowSelf: tracker.allowSelf,
    pileOns: tracker.pileOns,
  })
  const { save, pending } = useSave(tracker)

  return (
    <Card variant="plain" id="access" className={SECTION_SCROLL_MARGIN}>
      <form
        onSubmit={(e) => {
          e.preventDefault()
          void save(draft)
        }}
        className="flex flex-col gap-6"
      >
        <CardHeader>
          <CardTitle>Who can react</CardTitle>
          <CardDescription>Whose {reactionsText(tracker)} count.</CardDescription>
        </CardHeader>
        <CardContent>
          <FieldGroup>
            <TrackerAccessField
              access={draft.access}
              roleIds={draft.roleIds}
              onChange={(access, roleIds) => setDraft({ ...draft, access, roleIds })}
            />
            <Field orientation="horizontal">
              <FieldContent>
                <FieldLabel htmlFor="tracker-self">Count self-reactions</FieldLabel>
                <FieldDescription>Reacting to your own message gives you a point.</FieldDescription>
              </FieldContent>
              <Switch
                id="tracker-self"
                checked={draft.allowSelf}
                onCheckedChange={(allowSelf) => setDraft({ ...draft, allowSelf })}
              />
            </Field>
            <Field orientation="horizontal">
              <FieldContent>
                <FieldLabel htmlFor="tracker-pile-ons">Count pile-ons against the reactor</FieldLabel>
                <FieldDescription>
                  The first reaction on a message counts for its author. Anyone who adds it after that gets the
                  point instead.
                </FieldDescription>
              </FieldContent>
              <Switch
                id="tracker-pile-ons"
                checked={draft.pileOns}
                onCheckedChange={(pileOns) => setDraft({ ...draft, pileOns })}
              />
            </Field>
          </FieldGroup>
        </CardContent>
        <SaveFooter dirty={dirty} pending={pending} onReset={reset} />
      </form>
    </Card>
  )
}

function ChannelsCard({ tracker }: { tracker: Tracker }) {
  const { draft, setDraft, dirty, reset } = useDraft({ mode: tracker.channelMode, ids: tracker.channelIds })
  const { save, pending } = useSave(tracker)

  return (
    <Card variant="plain" id="channels" className={SECTION_SCROLL_MARGIN}>
      <form
        onSubmit={(e) => {
          e.preventDefault()
          void save({ channelMode: draft.mode, channelIds: draft.mode === "all" ? [] : draft.ids })
        }}
        className="flex flex-col gap-6"
      >
        <CardHeader>
          <CardTitle>Channels</CardTitle>
          <CardDescription>
            {tracker.kind === "soundboard"
              ? "Which voice channels it counts sounds in."
              : "Where it counts."}
          </CardDescription>
        </CardHeader>
        <CardContent className="flex flex-col gap-4">
          <ChannelFilterField
            mode={draft.mode}
            ids={draft.ids}
            onChange={(mode, ids) => setDraft({ mode, ids })}
            kind={tracker.kind}
          />
          {/* That's about reading message history, which soundboard trackers don't. */}
          {tracker.kind !== "soundboard" && <UnreadableChannels />}
        </CardContent>
        <SaveFooter
          dirty={dirty}
          pending={pending}
          onReset={reset}
          disabled={draft.mode !== "all" && draft.ids.length === 0}
        />
      </form>
    </Card>
  )
}

function AnnounceCard({ tracker }: { tracker: Tracker }) {
  const saved: AnnounceDraft = {
    on: Boolean(tracker.announce),
    channelId: tracker.announce?.channelId ?? null,
    template: tracker.announce?.template ?? defaultAnnounceTemplate(tracker.kind),
    rescindTemplate: tracker.announce?.rescindTemplate ?? DEFAULT_RESCIND_TEMPLATE,
    pileOnTemplate: tracker.announce?.pileOnTemplate ?? DEFAULT_PILE_ON_TEMPLATE,
    pileOnRescindTemplate: tracker.announce?.pileOnRescindTemplate ?? DEFAULT_PILE_ON_RESCIND_TEMPLATE,
    ping: tracker.announce?.ping ?? false,
    quote: tracker.announce?.quote ?? false,
  }
  const { draft, setDraft, dirty, reset } = useDraft(saved)
  const { save, pending } = useSave(tracker)
  const invalid =
    draft.on &&
    (!draft.channelId ||
      !draft.template.trim() ||
      !draft.rescindTemplate.trim() ||
      (tracker.pileOns && (!draft.pileOnTemplate.trim() || !draft.pileOnRescindTemplate.trim())))
  // What Otto is missing in the channel, in the same words as the dashboard's post problems.
  const problem = usePostProblemText("announcements")(tracker.announce?.channelId)

  return (
    <Card variant="plain" id="announcements" className={SECTION_SCROLL_MARGIN}>
      <form
        onSubmit={(e) => {
          e.preventDefault()
          void save({
            announce:
              draft.on && draft.channelId
                ? {
                    channelId: draft.channelId,
                    template: draft.template,
                    rescindTemplate: draft.rescindTemplate,
                    pileOnTemplate: draft.pileOnTemplate,
                    pileOnRescindTemplate: draft.pileOnRescindTemplate,
                    ping: draft.ping,
                    quote: draft.quote,
                  }
                : null,
          })
        }}
        className="flex flex-col gap-6"
      >
        <CardHeader>
          <CardTitle>Announcements</CardTitle>
          <CardDescription>
            {tracker.kind === "emojiUse"
              ? "Post in a channel every time someone uses it."
              : "Post in a channel every time a reaction counts, and when someone takes theirs back."}
          </CardDescription>
          <CardAction>
            <Switch
              aria-label="Announce each one"
              checked={draft.on}
              onCheckedChange={(on) => setDraft({ ...draft, on })}
            />
          </CardAction>
        </CardHeader>
        {(draft.on || tracker.announceError) && (
          <CardContent>
            <FieldGroup>
              {tracker.announceError && (
                <Alert variant="warning">
                  <Icon icon={Alert02Icon} />
                  <AlertTitle>The last announcement didn&apos;t post</AlertTitle>
                  {problem ? (
                    <AlertDescription className="flex flex-col gap-3">
                      <p>{problem}</p>
                      <PostProblemHint />
                    </AlertDescription>
                  ) : (
                    <AlertDescription>{tracker.announceError}</AlertDescription>
                  )}
                </Alert>
              )}
              {draft.on && (
                <AnnounceEditor
                  value={draft}
                  onChange={setDraft}
                  emoji={tracker.emojiDisplay}
                  name={tracker.name}
                  pileOns={tracker.pileOns}
                  kind={tracker.kind}
                />
              )}
            </FieldGroup>
          </CardContent>
        )}
        <SaveFooter dirty={dirty} pending={pending} onReset={reset} disabled={invalid} />
      </form>
    </Card>
  )
}

/** "Show top reactors": a Top reactors tab on its leaderboard. Saves the moment it's switched. */
function TopReactorsCard({ tracker }: { tracker: Tracker }) {
  const { guildId } = useGuild()
  const update = useMutation(api.trackers.update)
  const toggle = async (showTopReactors: boolean) => {
    try {
      await update({ guildId, trackerId: tracker._id, showTopReactors })
      toast.add({ title: showTopReactors ? "Showing top reactors" : "Not showing top reactors", type: "success" })
    } catch (error) {
      toast.add({ title: "Couldn't update", description: errorMessage(error), type: "error" })
    }
  }
  const leaderboard = `/g/${guildId}/leaderboards?tracker=${encodeURIComponent(tracker.key)}&view=reactors`

  return (
    <Card variant="plain" id="top-reactors" className={SECTION_SCROLL_MARGIN}>
      <CardHeader>
        <CardTitle>Show top reactors</CardTitle>
        <CardDescription>
          Add a Top reactors tab to its leaderboard. It ranks who reacts with {reactionsText(tracker)} the most.
        </CardDescription>
        <CardAction>
          <Switch
            aria-label="Show top reactors"
            checked={tracker.showTopReactors}
            onCheckedChange={(on) => void toggle(on)}
          />
        </CardAction>
      </CardHeader>
      <CardContent className="flex flex-col gap-3 text-sm text-pretty text-muted-foreground">
        <p className={tracker.showTopReactors ? "trim-t" : "trim-y"}>
          Everyone who can see the leaderboard sees it, here, on the Server Hub and with /{tracker.key} in Discord.
          Members who hide themselves from leaderboards stay hidden. Turning it on counts past reactions too.
        </p>
        {tracker.showTopReactors && (
          <p className="trim-b">
            {tracker.topReactorsCatchingUp ? (
              <span className="inline-flex items-center gap-2">
                <Spinner />
                Counting past reactions. The Top reactors tab fills in as it goes.
              </span>
            ) : (
              <>
                See it on{" "}
                <Link href={leaderboard} className={TEXT_LINK}>
                  Leaderboards
                </Link>
                .
              </>
            )}
          </p>
        )}
      </CardContent>
    </Card>
  )
}

function PastMessagesCard({
  tracker,
  running,
  job,
}: {
  tracker: Tracker
  running: boolean
  job: Parameters<typeof JobStatus>[0]["job"]
}) {
  return (
    <Card variant="plain" id="past-messages" className={SECTION_SCROLL_MARGIN}>
      <CardHeader>
        <CardTitle>Past messages</CardTitle>
        <CardDescription>
          Count {countedText(tracker)} from before Otto was watching. Nothing is counted twice, so it&apos;s safe to
          run again, and it never posts announcements.
        </CardDescription>
      </CardHeader>
      {job && (
        // JobStatus renders nothing for some finished jobs; hiding the empty box keeps the gap single.
        <CardContent className="empty:hidden">
          <JobStatus job={job} />
        </CardContent>
      )}
      <CardFooter className="justify-end">
        <BackfillDialog tracker={tracker} running={running} variant="button" />
      </CardFooter>
    </Card>
  )
}

function DangerCard({ tracker }: { tracker: Tracker }) {
  const { guildId } = useGuild()
  const router = useRouter()
  const remove = useMutation(api.trackers.remove)
  return (
    <DangerZone id="danger" className={SECTION_SCROLL_MARGIN} description="Delete this tracker and its counts.">
      <Field orientation="horizontal" className={FIELD_ACTION_BELOW_ON_PHONES}>
        <FieldContent>
          <FieldLabel>Delete this tracker</FieldLabel>
          <FieldDescription>
            Deleting removes the tracker, its /{tracker.key} command and every count on its leaderboards. To pause
            counting instead, turn off Counting at the top.
          </FieldDescription>
        </FieldContent>
        <AlertDialog>
          <AlertDialogTrigger
            render={
              <Button variant="destructive">
                <Icon icon={Delete02Icon} data-icon="inline-start" />
                Delete
              </Button>
            }
          />
          <AlertDialogContent>
            <AlertDialogHeader>
              <AlertDialogTitle>Delete {trackerLabel(tracker)}?</AlertDialogTitle>
              <AlertDialogDescription>
                This deletes the tracker and every count on its leaderboards. It can&apos;t be undone.
              </AlertDialogDescription>
            </AlertDialogHeader>
            <AlertDialogFooter>
              <AlertDialogCancel>Cancel</AlertDialogCancel>
              <AlertDialogAction
                variant="destructive"
                onClick={async () => {
                  try {
                    await remove({ guildId, trackerId: tracker._id })
                    track("tracker_deleted")
                    toast.add({ title: `Deleted ${trackerLabel(tracker)}`, type: "success" })
                    router.push(`/g/${guildId}/trackers`)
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
      </Field>
    </DangerZone>
  )
}
