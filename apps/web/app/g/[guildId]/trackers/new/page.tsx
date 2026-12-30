"use client"

import * as React from "react"
import Link from "next/link"
import { useRouter } from "next/navigation"
import { useMutation, useQuery } from "convex/react"
import { TallyFiveIcon } from "@hugeicons/core-free-icons"
import { api } from "@repo/backend/convex/_generated/api"

import { useGuild } from "@/components/app/guild-context"
import { trackerLabel } from "@/components/app/leaderboard-view"
import { BackLink } from "@/components/app/links"
import { atLimit } from "@/components/app/list-limit"
import type { Tracker } from "@/components/app/trackers/backfill"
import { CountedEmojiFields, NameFields } from "@/components/app/trackers/fields"
import { EMPTY_MATCH, matchChanges, MatchFields, matchProblem } from "@/components/app/trackers/match-fields"
import {
  BUSIEST_ANYWHERE,
  EVERY_SOUND,
  SoundsField,
  soundsReady,
  useSoundOptions,
  voiceChanges,
  VoiceFields,
  voiceReady,
} from "@/components/app/trackers/soundboard-fields"
import { Button } from "@/components/ui/button"
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card"
import { ChoiceCards } from "@/components/ui/choice-cards"
import { Empty, EmptyContent, EmptyDescription, EmptyHeader, EmptyMedia, EmptyTitle } from "@/components/ui/empty"
import { FieldGroup } from "@/components/ui/field"
import { Icon } from "@/components/ui/icon"
import { Skeleton } from "@/components/ui/skeleton"
import { Spinner } from "@/components/ui/spinner"
import { toast } from "@/components/ui/toast"
import { track } from "@/lib/analytics"
import { errorMessage } from "@/lib/errors"

type Kind = Tracker["kind"]

const KINDS: { value: Kind; label: string; description: string }[] = [
  {
    value: "reaction",
    label: "Emoji reactions",
    description: "A point when someone reacts to your message with its emoji.",
  },
  {
    value: "phrase",
    label: "A phrase",
    description: "A point for each message that says it or matches a pattern.",
  },
  {
    value: "emojiUse",
    label: "Emoji use",
    description: "A point for each message you use its emoji in, and for reacting with it.",
  },
  {
    value: "soundboard",
    label: "Soundboard sounds",
    description: "A point for each sound you play. Otto joins a voice channel to hear them.",
  },
]

const EXAMPLE_NAMES: Record<Kind, string> = {
  reaction: "Kudos",
  phrase: "Ayo WTF",
  emojiUse: "Skull",
  soundboard: "DJ",
}

/** What a new tracker counts and its name. Who counts, channels and announcements are set up on its own page next. */
export default function NewTrackerPage() {
  const { guildId } = useGuild()
  const trackers = useQuery(api.trackers.list, { guildId })
  const limits = useQuery(api.guilds.listLimits, { guildId })
  const base = `/g/${guildId}/trackers`

  return (
    <div className="flex max-w-3xl flex-col gap-10">
      <title>New tracker</title>
      <div className="flex flex-col gap-4">
        <BackLink href={base}>Trackers</BackLink>
        <h2 className="trim-y text-xl font-medium">New tracker</h2>
      </div>
      {trackers === undefined || limits === undefined ? (
        <div className="flex flex-col gap-6">
          <Skeleton className="h-52" />
          <Skeleton className="h-32" />
        </div>
      ) : atLimit(trackers.length, limits.trackers) ? (
        <Empty className="border">
          <EmptyHeader>
            <EmptyMedia variant="icon">
              <Icon icon={TallyFiveIcon} />
            </EmptyMedia>
            <EmptyTitle>No room for another tracker</EmptyTitle>
            <EmptyDescription>
              This server has {trackers.length} trackers, the most it can have. Delete one to make a new one.
            </EmptyDescription>
          </EmptyHeader>
          <EmptyContent>
            <Button variant="outline" render={<Link href={base} />}>
              Back to trackers
            </Button>
          </EmptyContent>
        </Empty>
      ) : (
        <NewTrackerForm />
      )}
    </div>
  )
}

function NewTrackerForm() {
  const { guildId } = useGuild()
  const router = useRouter()
  const create = useMutation(api.trackers.create)
  const sounds = useSoundOptions()
  const [pending, setPending] = React.useState(false)
  const [kind, setKind] = React.useState<Kind>("reaction")
  const [name, setName] = React.useState("")
  const [emojis, setEmojis] = React.useState<string[]>([])
  const [countReactions, setCountReactions] = React.useState(true)
  const [match, setMatch] = React.useState(EMPTY_MATCH)
  const [soundsDraft, setSoundsDraft] = React.useState(EVERY_SOUND)
  const [voice, setVoice] = React.useState(BUSIEST_ANYWHERE)
  const [pickedIcon, setPickedIcon] = React.useState<string | null>(null)

  const countsEmoji = kind === "reaction" || kind === "emojiUse"
  const icon = pickedIcon ?? (kind === "phrase" ? "💬" : "🔊")
  const seat = voice.seat
  // A single picked channel hides the filter, so one chosen before that doesn't apply.
  const voiceDraft = seat === "busiest" ? voice : { ...voice, mode: "all" as const }

  const missing =
    countsEmoji && emojis.length === 0
      ? "Pick an emoji to count."
      : kind === "phrase" && matchProblem(match) !== null
        ? "Add a phrase or a pattern to count."
        : kind === "soundboard" && !soundsReady(soundsDraft)
          ? "Pick a sound to count."
          : kind === "soundboard" && !voiceReady(voiceDraft)
            ? seat
              ? "Pick at least one voice channel or category."
              : "Pick where Otto sits."
            : !name.trim()
              ? "Give it a name."
              : null

  const submit = async (event: React.FormEvent) => {
    event.preventDefault()
    setPending(true)
    try {
      const created = await create({
        guildId,
        kind,
        name,
        ...(countsEmoji ? { emojis } : { emoji: icon }),
        ...(kind === "emojiUse" ? { countReactions } : {}),
        ...(kind === "phrase" ? matchChanges(match) : {}),
        ...(kind === "soundboard" && seat
          ? { sounds: sounds.picked(soundsDraft), ...voiceChanges(voiceDraft, seat) }
          : {}),
      })
      track("tracker_created", { kind })
      toast.add({ title: "Tracker added", description: trackerLabel(created), type: "success" })
      router.replace(`/g/${guildId}/trackers/${encodeURIComponent(created.key)}`)
    } catch (error) {
      toast.add({ title: "Couldn't create", description: errorMessage(error), type: "error" })
      setPending(false)
    }
  }

  return (
    <form onSubmit={submit} className="flex flex-col gap-10">
      <Card variant="plain">
        <CardHeader>
          <CardTitle>What it counts</CardTitle>
          <CardDescription>
            You can&apos;t change the kind later. You can change everything else.
          </CardDescription>
        </CardHeader>
        <CardContent>
          <FieldGroup>
            <ChoiceCards
              aria-label="What it counts"
              value={kind}
              onValueChange={setKind}
              options={KINDS}
              className="sm:grid sm:grid-cols-2"
            />
            {countsEmoji && (
              <CountedEmojiFields
                idPrefix="new-tracker"
                kind={kind}
                emojis={emojis}
                onEmojisChange={setEmojis}
                countReactions={countReactions}
                onCountReactionsChange={setCountReactions}
              />
            )}
            {kind === "phrase" && <MatchFields idPrefix="new-tracker" value={match} onChange={setMatch} />}
            {kind === "soundboard" && (
              <SoundsField
                label="Sounds to count"
                id="new-tracker-sounds"
                value={soundsDraft}
                onChange={setSoundsDraft}
                sounds={sounds}
              />
            )}
          </FieldGroup>
        </CardContent>
      </Card>

      {kind === "soundboard" && (
        <Card variant="plain">
          <CardHeader>
            <CardTitle>Voice</CardTitle>
            <CardDescription>Otto only hears sounds in the voice channel it&apos;s in.</CardDescription>
          </CardHeader>
          <CardContent>
            <FieldGroup>
              <VoiceFields idPrefix="new-tracker" value={voice} onChange={setVoice} />
            </FieldGroup>
          </CardContent>
        </Card>
      )}

      <NameFields
        idPrefix="new-tracker"
        name={name}
        onNameChange={setName}
        nameHint="Also its command, like /kudos."
        placeholder={EXAMPLE_NAMES[kind]}
        {...(!countsEmoji && { icon, onIconChange: setPickedIcon })}
      />

      <div className="flex items-center justify-end gap-4">
        <p id="new-tracker-missing" aria-live="polite" className="text-end text-sm text-pretty text-muted-foreground">
          {missing ?? "You can set up the rest next."}
        </p>
        <Button type="submit" disabled={pending || missing !== null} aria-describedby="new-tracker-missing">
          {pending && <Spinner data-icon="inline-start" />}
          Create tracker
        </Button>
      </div>
    </form>
  )
}
