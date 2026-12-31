"use client"

import * as React from "react"
import { Collapsible } from "@base-ui/react/collapsible"
import { AiMagicIcon } from "@hugeicons/core-free-icons"
import { useAction } from "convex/react"
import { api } from "@repo/backend/convex/_generated/api"
import {
  allowsDarkHumor,
  MAX_PERSONALITY_NOTES,
  PERSONALITIES,
  type PersonalityPreset,
} from "@repo/backend/convex/lib/personality"

import { DiscordReplyPreview } from "@/components/app/discord-preview"
import { useGuild } from "@/components/app/guild-context"
import { PageSection } from "@/components/app/page-section"
import { PostChannelsPicker } from "@/components/app/pickers"
import { SaveFooter } from "@/components/app/save-footer"
import { SettingRow } from "@/components/app/setting-row"
import { Button } from "@/components/ui/button"
import { Card, CardContent } from "@/components/ui/card"
import { Field, FieldDescription, FieldLabel } from "@/components/ui/field"
import { Icon } from "@/components/ui/icon"
import { SegmentedControl } from "@/components/ui/segmented-control"
import { Spinner } from "@/components/ui/spinner"
import { Switch } from "@/components/ui/switch"
import { Textarea } from "@/components/ui/textarea"
import { useSmoothHeight } from "@/hooks/use-smooth-height"
import { useSteadyPageEnd } from "@/hooks/use-steady-page-end"
import { errorMessage } from "@/lib/errors"
import { useRevealGrowth } from "@/lib/use-reveal-growth"
import { cn } from "@/lib/utils"

const PRESETS = Object.keys(PERSONALITIES) as PersonalityPreset[]

const HELP: Record<PersonalityPreset, string> = {
  friendly: "Warm and upbeat. Jokes with people, but doesn't tease them.",
  playful: "Cheeky and quick. Teases people lightly once they tease Otto.",
  savage:
    "Easygoing until someone teases or insults Otto. Then it roasts them hard, and swears. Dark humor adds jokes about death and how miserable Otto is.",
}

const EXAMPLE = {
  asker: "Mira",
  message: "you're useless",
  replies: {
    friendly: "Useless, but always happy to see you.",
    playful: "And yet I'm the first one you talk to.",
    savage: "You're the one losing a fucking argument to a chatbot.",
  } satisfies Record<PersonalityPreset, string>,
  darkReply: "I've been to funerals with a better comeback.",
}

type Save = (
  changes: { personality?: PersonalityPreset; darkHumor?: boolean; personalityNotes?: string },
  message: string
) => Promise<boolean>

/** How Otto sounds in its jokes and @Otto answers: a preset, and the server's own description on top. */
export function OttoPersonality({
  preset,
  darkHumor,
  notes,
  disabled,
  save,
}: {
  preset: PersonalityPreset
  darkHumor: boolean
  notes: string
  disabled: boolean
  save: Save
}) {
  useSteadyPageEnd(preset)
  return (
    <PageSection
      id="personality"
      title="Personality"
      intro={
        disabled
          ? "How Otto sounds when AI writes its jokes and answers. Turn on AI answers to change it."
          : "How Otto sounds when AI writes its jokes and answers. Summaries stay neutral. Otto never uses slurs or jokes about members’ self-harm."
      }
    >
      <div className="flex flex-col gap-4">
        <SettingRow title="Style" control="choices" disabled={disabled} below={<StyleHelp preset={preset} />}>
          <SegmentedControl
            aria-label="Style"
            value={preset}
            onValueChange={(next) => {
              if (next !== preset) void save({ personality: next }, `Otto is now ${PERSONALITIES[next].toLowerCase()}`)
            }}
            options={PRESETS.map((value) => ({ value, label: PERSONALITIES[value], disabled }))}
          />
        </SettingRow>
        <div>
          <Example preset={preset} darkHumor={darkHumor} />
          <DarkHumor preset={preset} on={darkHumor} disabled={disabled} save={save} />
        </div>
      </div>
      <Description key={notes} notes={notes} disabled={disabled} save={save} />
    </PageSection>
  )
}

/** The padding is room for the ends of letters like "g", which the trimmed text would lose to the clipping. */
function StyleHelp({ preset }: { preset: PersonalityPreset }) {
  const ref = useSmoothHeight<HTMLDivElement>(preset)
  return (
    <div ref={ref} className="-my-1.5 overflow-clip py-1.5">
      <FieldDescription className="text-pretty!">{HELP[preset]}</FieldDescription>
    </div>
  )
}

/** Both of Savage's replies share one cell, so the dark humor switch under them stays put when it's used. */
function Example({ preset, darkHumor }: { preset: PersonalityPreset; darkHumor: boolean }) {
  const ref = useSmoothHeight<HTMLDivElement>(preset)
  const usual = EXAMPLE.replies[preset]
  const replies = allowsDarkHumor(preset) ? [usual, EXAMPLE.darkReply] : [usual]
  const shown = allowsDarkHumor(preset) && darkHumor ? EXAMPLE.darkReply : usual
  return (
    <div ref={ref} className="overflow-clip rounded-2xl bg-muted/60">
      <div className="grid grid-cols-1">
        {replies.map((reply) => (
          <div
            key={reply}
            aria-hidden={reply !== shown}
            className={cn("[grid-area:1/1]", reply !== shown && "invisible")}
          >
            <DiscordReplyPreview
              className="bg-transparent"
              asker={EXAMPLE.asker}
              question={EXAMPLE.message}
              reply={reply}
              channelNames={[]}
            />
          </div>
        ))}
      </div>
    </div>
  )
}

function DarkHumor({
  preset,
  on,
  disabled,
  save,
}: {
  preset: PersonalityPreset
  on: boolean
  disabled: boolean
  save: Save
}) {
  const ref = useSmoothHeight<HTMLDivElement>(preset)
  const offered = allowsDarkHumor(preset)
  return (
    <div ref={ref} inert={!offered} className={cn("-mb-1.5 overflow-y-clip pb-1.5", !offered && "h-0")}>
      <div className="pt-4">
        <SettingRow controlId="dark-humor" disabled={disabled} title="Dark humor">
          <Switch
            id="dark-humor"
            disabled={disabled}
            checked={on}
            onCheckedChange={(next) => void save({ darkHumor: next }, next ? "Dark humor is on" : "Dark humor is off")}
          />
        </SettingRow>
      </div>
    </div>
  )
}

function Description({ notes, disabled, save }: { notes: string; disabled: boolean; save: Save }) {
  const [text, setText] = React.useState(notes)
  const [pending, setPending] = React.useState(false)
  const [drafting, setDrafting] = React.useState(false)
  const draftFilledIn = React.useRef<string | null>(null)
  const latestText = React.useRef(notes)
  const field = React.useRef<HTMLDivElement>(null)
  const next = text.trim()

  const write = (value: string) => {
    latestText.current = value
    setText(value)
  }
  const fillIn = (draft: string) => {
    draftFilledIn.current = draft
    write(draft)
  }
  const hasOwnWords = () => latestText.current.trim() !== "" && latestText.current !== draftFilledIn.current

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
          <Field ref={field} data-disabled={disabled}>
            <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2">
              <FieldLabel htmlFor="personality-notes">Describe how Otto should sound (optional)</FieldLabel>
              <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-2 max-sm:basis-full">
                <span className="min-w-[10ch] shrink-0 text-sm text-muted-foreground tabular-nums sm:text-end">
                  {text.length} of {MAX_PERSONALITY_NOTES}
                </span>
                <Button
                  type="button"
                  variant="ghost"
                  size="xs"
                  disabled={disabled}
                  aria-expanded={drafting}
                  aria-controls="personality-draft"
                  onClick={() => setDrafting(!drafting)}
                >
                  <Icon icon={AiMagicIcon} data-icon="inline-start" />
                  Write with AI
                </Button>
              </div>
            </div>
            <DraftFromChat open={drafting && !disabled} field={field} hasOwnWords={hasOwnWords} onDraft={fillIn} />
            <Textarea
              id="personality-notes"
              value={text}
              maxLength={MAX_PERSONALITY_NOTES}
              disabled={disabled}
              placeholder="Talks like a tired race engineer. Blames the tires for everything."
              onChange={(event) => write(event.target.value)}
            />
            <FieldDescription>
              If this and the style disagree, Otto follows this. The example above doesn&apos;t change.
            </FieldDescription>
          </Field>
        </CardContent>
        <SaveFooter dirty={next !== notes} pending={pending} disabled={disabled} onReset={() => write(notes)} />
      </Card>
    </form>
  )
}

const MAX_CHANNELS = 3

/** Drafts the description from chat. A draft never replaces the manager's own words unless they say so. */
function DraftFromChat({
  open,
  field,
  hasOwnWords,
  onDraft,
}: {
  open: boolean
  field: React.RefObject<HTMLElement | null>
  hasOwnWords: () => boolean
  onDraft: (draft: string) => void
}) {
  const { guildId } = useGuild()
  const writeDraft = useAction(api.personalityDraft.write)
  const [channels, setChannels] = React.useState<string[]>([])
  const [pending, setPending] = React.useState(false)
  const [error, setError] = React.useState<string | null>(null)
  const [last, setLast] = React.useState<string | null>(null)
  const [offered, setOffered] = React.useState<string | null>(null)
  const panel = useRevealGrowth(field)

  const draft = async () => {
    setPending(true)
    setError(null)
    try {
      const { description } = await writeDraft({ guildId, channelIds: channels, current: last ?? undefined })
      setLast(description)
      if (hasOwnWords()) setOffered(description)
      else {
        setOffered(null)
        onDraft(description)
      }
    } catch (failure) {
      setError(errorMessage(failure))
    } finally {
      setPending(false)
    }
  }

  return (
    <Collapsible.Root open={open}>
      <Collapsible.Panel
        ref={panel}
        id="personality-draft"
        className="h-(--collapsible-panel-height) overflow-clip transition-[height] duration-200 ease-out [overflow-clip-margin:4px] data-ending-style:h-0 data-starting-style:h-0 motion-reduce:transition-none"
      >
        <div className="flex flex-col gap-4 pb-2">
          <Field>
            <FieldLabel htmlFor="personality-channels">Channels to learn from</FieldLabel>
            <PostChannelsPicker
              id="personality-channels"
              value={channels}
              onChange={setChannels}
              max={MAX_CHANNELS}
              only={(channel) => channel.everyoneCanView && channel.readable}
              empty="There are no channels that everyone can see and Otto can read."
            />
            <FieldDescription>Up to {MAX_CHANNELS}. Only channels everyone can see are listed.</FieldDescription>
          </Field>
          <div className="flex items-start justify-between gap-4 max-sm:flex-col max-sm:items-stretch">
            <DraftStatus pending={pending} error={error} />
            <Button
              type="button"
              variant="secondary"
              disabled={channels.length === 0 || pending}
              onClick={() => void draft()}
            >
              {pending ? <Spinner data-icon="inline-start" /> : <Icon icon={AiMagicIcon} data-icon="inline-start" />}
              {last ? "Try another" : "Write a draft"}
            </Button>
          </div>
          {offered && (
            <div className="flex flex-col gap-3">
              <p className="text-sm font-medium">Otto&apos;s draft</p>
              <p className="rounded-2xl bg-muted/60 p-4 text-sm text-pretty break-words">{offered}</p>
              <div className="grid grid-cols-[repeat(auto-fit,minmax(min(100%,8rem),1fr))] gap-2 sm:flex sm:justify-end">
                <Button type="button" variant="outline" onClick={() => setOffered(null)}>
                  Keep mine
                </Button>
                <Button
                  type="button"
                  variant="secondary"
                  onClick={() => {
                    onDraft(offered)
                    setOffered(null)
                  }}
                >
                  Replace mine
                </Button>
              </div>
            </div>
          )}
        </div>
      </Collapsible.Panel>
    </Collapsible.Root>
  )
}

/** Keeps the height of what it says at rest, so the button and the text box stay put while Otto writes. */
function DraftStatus({ pending, error }: { pending: boolean; error: string | null }) {
  const reads =
    "Otto reads up to 500 recent messages and sends them to Anthropic without usernames. It doesn't keep them."
  return (
    <p className="grid flex-1 grid-cols-1 text-sm text-pretty text-muted-foreground">
      <span aria-hidden className="invisible [grid-area:1/1]">
        {reads}
      </span>
      <span role="status" className={cn("[grid-area:1/1]", error && "text-destructive")}>
        {error ?? (pending ? "Reading recent chat and writing a draft…" : reads)}
      </span>
    </p>
  )
}
