"use client"

import * as React from "react"
import { useAction } from "convex/react"
import { api } from "@repo/backend/convex/_generated/api"
import { countsInChannel } from "@repo/backend/convex/lib/channels"

import { useGuild } from "@/components/app/guild-context"
import { SoundPicker, VoiceSeatPicker, type SoundOption, type VoiceSeat } from "@/components/app/pickers"
import type { Tracker } from "@/components/app/trackers/backfill"
import { ChannelFilterField, type ChannelMode } from "@/components/app/trackers/fields"
import { ChoiceCards } from "@/components/ui/choice-cards"
import { Field, FieldDescription, FieldLabel } from "@/components/ui/field"
import { errorMessage } from "@/lib/errors"

type SavedSounds = Tracker["sounds"]

export type SoundsDraft = { mode: "all" | "only"; ids: string[] }

export const EVERY_SOUND: SoundsDraft = { mode: "all", ids: [] }

/** Whether the picked sounds can be saved: "Only these" needs at least one. */
export const soundsReady = (draft: SoundsDraft) => draft.mode === "all" || draft.ids.length > 0

const NO_SOUNDS: SavedSounds = []

/**
 * The sounds a tracker can count, and `picked`, which turns a draft into what's
 * saved. `saved` sounds stay listed, with their names, even if the server has
 * since deleted them.
 */
export function useSoundOptions(saved: SavedSounds = NO_SOUNDS) {
  const { guildId } = useGuild()
  const list = useAction(api.soundboard.list)
  const [available, setAvailable] = React.useState<SoundOption[] | null>(null)
  const [error, setError] = React.useState<string | null>(null)
  React.useEffect(() => {
    let current = true
    list({ guildId })
      .then((sounds) => current && setAvailable(sounds))
      .catch((e) => current && setError(errorMessage(e)))
    return () => {
      current = false
    }
  }, [guildId, list])

  const options: SoundOption[] = [
    ...(available ?? []),
    ...saved.filter((s) => !available?.some((a) => a.id === s.id)).map((s) => ({ ...s, server: true })),
  ]
  const picked = (draft: SoundsDraft): SavedSounds =>
    draft.mode === "all"
      ? []
      : draft.ids.flatMap((id) => {
          const sound = options.find((o) => o.id === id)
          return sound ? [{ id, name: sound.name, ...(sound.emoji ? { emoji: sound.emoji } : {}) }] : []
        })
  return { options, picked, error, loading: available === null && error === null }
}

/** Which soundboard sounds count: every one, or only some. */
export function SoundsField({
  label,
  id,
  value,
  onChange,
  sounds,
}: {
  /** Shown above the choices, where the card's title doesn't already say what they are. */
  label?: string
  id: string
  value: SoundsDraft
  onChange: (value: SoundsDraft) => void
  sounds: ReturnType<typeof useSoundOptions>
}) {
  return (
    <Field>
      {label && <FieldLabel>{label}</FieldLabel>}
      <ChoiceCards
        aria-label={label ?? "Sounds"}
        value={value.mode}
        onValueChange={(mode) => onChange({ ...value, mode })}
        options={[
          {
            value: "all",
            label: "Every sound",
            description: "Your server's, Discord's own, and ones from other servers.",
          },
          {
            value: "only",
            label: "Only these",
            reveal: (
              <>
                <SoundPicker
                  id={id}
                  aria-label="Sounds"
                  sounds={sounds.options}
                  loading={sounds.loading}
                  value={value.ids}
                  onChange={(ids) => onChange({ ...value, ids })}
                />
                {sounds.error && <p className="text-sm text-pretty text-warning">{sounds.error}</p>}
              </>
            ),
          },
        ]}
      />
    </Field>
  )
}

export type VoiceDraft = { seat: VoiceSeat | null; mode: ChannelMode; ids: string[] }

export const BUSIEST_ANYWHERE: VoiceDraft = { seat: "busiest", mode: "all", ids: [] }

/** Whether the voice settings can be saved: a place to sit, and channels for a filter that needs them. */
export const voiceReady = (draft: VoiceDraft) => draft.seat !== null && (draft.mode === "all" || draft.ids.length > 0)

/** The voice settings as `trackers.create` and `trackers.update` take them. */
export function voiceChanges({ mode, ids }: VoiceDraft, voiceSeat: VoiceSeat) {
  return { voiceSeat, channelMode: mode, channelIds: mode === "all" ? [] : ids }
}

/**
 * Where Otto sits to hear sounds, and the voice channels the tracker counts in.
 * "Follow the busiest channel" only ever joins those, so they're one choice.
 * A new tracker leaves the channels out for a single picked channel (`alwaysFilter`
 * shows them anyway, so a saved filter is never hidden).
 */
export function VoiceFields({
  idPrefix,
  value,
  onChange,
  alwaysFilter = false,
}: {
  idPrefix: string
  value: VoiceDraft
  onChange: (value: VoiceDraft) => void
  alwaysFilter?: boolean
}) {
  const { resources, channelName } = useGuild()
  const { seat } = value
  const busiest = seat === "busiest"
  const showFilter = busiest || alwaysFilter
  // A picked channel the filter leaves out: Otto would sit there and count nothing.
  const picked = seat && !busiest ? resources?.allChannels.find((c) => c.id === seat.channelId) : undefined
  const leftOut =
    showFilter &&
    picked &&
    !countsInChannel(
      { channelMode: value.mode, channelIds: value.ids },
      picked.parentId ? [picked.id, picked.parentId] : [picked.id]
    )

  return (
    <>
      <Field>
        <FieldLabel htmlFor={`${idPrefix}-voice`}>Where Otto sits</FieldLabel>
        <VoiceSeatPicker
          id={`${idPrefix}-voice`}
          value={seat}
          onChange={(next) => onChange({ ...value, seat: next })}
        />
        {leftOut && (
          <p className="text-sm text-pretty text-warning">
            {channelName(picked.id)} isn&apos;t one of the voice channels this tracker counts in, so sounds played there
            won&apos;t count.
          </p>
        )}
        <FieldDescription>
          {busiest
            ? "Otto stays in a channel until everyone leaves, then goes to the busiest one. It's always muted and deafened."
            : "Otto joins muted and deafened while people are there."}{" "}
          Sounds it misses can&apos;t be counted later. Otto needs the View Channel and Connect permissions.
        </FieldDescription>
      </Field>
      {showFilter && (
        <ChannelFilterField
          label={busiest ? "Channels it can follow people into" : "Channels it counts in"}
          mode={value.mode}
          ids={value.ids}
          onChange={(mode, ids) => onChange({ ...value, mode, ids })}
          kind="soundboard"
        />
      )}
    </>
  )
}
