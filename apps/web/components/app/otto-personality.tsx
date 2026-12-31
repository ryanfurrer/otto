"use client"

import * as React from "react"
import {
  MAX_PERSONALITY_NOTES,
  PERSONALITIES,
  type PersonalityPreset,
} from "@repo/backend/convex/lib/personality"

import { DiscordReplyPreview } from "@/components/app/discord-preview"
import { PageSection } from "@/components/app/page-section"
import { SaveFooter } from "@/components/app/save-footer"
import { SettingRow } from "@/components/app/setting-row"
import { Card, CardContent } from "@/components/ui/card"
import { Field, FieldDescription, FieldLabel } from "@/components/ui/field"
import { SegmentedControl } from "@/components/ui/segmented-control"
import { Textarea } from "@/components/ui/textarea"

const PRESETS = Object.keys(PERSONALITIES) as PersonalityPreset[]

const HELP: Record<PersonalityPreset, string> = {
  friendly: "Warm and upbeat. Jokes with people, but doesn't tease them.",
  playful: "Cheeky and quick, with light teasing.",
  savage: "Roasts people hard, and swears.",
}

const EXAMPLE = {
  asker: "Mira",
  message: "I just lost nine games in a row",
  replies: {
    friendly: "Nine games of practice, then. Grab a snack and go win the next one.",
    playful: "Nine in a row? That's not bad luck, that's a hobby.",
    savage: "Nine in a row. The other team should be paying you a salary.",
  } satisfies Record<PersonalityPreset, string>,
}

type Save = (changes: { personality?: PersonalityPreset; personalityNotes?: string }, message: string) => Promise<boolean>

/** How Otto sounds in its jokes and @Otto answers: a preset, and the server's own description on top. */
export function OttoPersonality({
  preset,
  notes,
  disabled,
  save,
}: {
  preset: PersonalityPreset
  notes: string
  disabled: boolean
  save: Save
}) {
  return (
    <PageSection
      id="personality"
      title="Personality"
      intro={
        disabled
          ? "How Otto sounds when AI writes its jokes and answers. Turn on AI answers to change it."
          : "How Otto sounds when AI writes its jokes and answers. Summaries stay neutral, and slurs are never allowed."
      }
    >
      <div className="flex flex-col gap-4">
        <SettingRow title="Style" help={HELP[preset]} control="choices" disabled={disabled}>
          <SegmentedControl
            aria-label="Style"
            value={preset}
            onValueChange={(next) => {
              if (next !== preset) void save({ personality: next }, `Otto is now ${PERSONALITIES[next].toLowerCase()}`)
            }}
            options={PRESETS.map((value) => ({ value, label: PERSONALITIES[value], disabled }))}
          />
        </SettingRow>
        <DiscordReplyPreview
          className="rounded-2xl"
          asker={EXAMPLE.asker}
          question={EXAMPLE.message}
          reply={EXAMPLE.replies[preset]}
          channelNames={[]}
        />
      </div>
      <Description key={notes} notes={notes} disabled={disabled} save={save} />
    </PageSection>
  )
}

function Description({ notes, disabled, save }: { notes: string; disabled: boolean; save: Save }) {
  const [text, setText] = React.useState(notes)
  const [pending, setPending] = React.useState(false)
  const next = text.trim()

  return (
    <form
      onSubmit={async (event) => {
        event.preventDefault()
        setPending(true)
        await save({ personalityNotes: next }, next ? "Description saved" : "Description removed")
        setPending(false)
      }}
    >
      <Card variant="plain">
        <CardContent>
          <Field data-disabled={disabled}>
            <div className="flex items-baseline justify-between gap-4">
              <FieldLabel htmlFor="personality-notes">Describe how Otto should sound (optional)</FieldLabel>
              <span className="text-sm text-muted-foreground tabular-nums">
                {text.length} of {MAX_PERSONALITY_NOTES}
              </span>
            </div>
            <Textarea
              id="personality-notes"
              value={text}
              maxLength={MAX_PERSONALITY_NOTES}
              disabled={disabled}
              placeholder="Talks like a tired race engineer. Blames the tires for everything."
              onChange={(event) => setText(event.target.value)}
            />
            <FieldDescription>
              If this and the style disagree, Otto follows this. The example above doesn&apos;t change. Your description
              goes to Anthropic each time AI writes a joke or an answer.
            </FieldDescription>
          </Field>
        </CardContent>
        <SaveFooter dirty={next !== notes} pending={pending} disabled={disabled} onReset={() => setText(notes)} />
      </Card>
    </form>
  )
}
