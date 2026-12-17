"use client"

import * as React from "react"
import Link from "next/link"
import { useParams, useRouter } from "next/navigation"
import { useAction, useMutation, useQuery } from "convex/react"
import { api } from "@repo/backend/convex/_generated/api"
import { DEFAULT_ANNOUNCE_TEMPLATE, DEFAULT_RESCIND_TEMPLATE } from "@repo/backend/convex/lib/announce"
import { DESCRIPTION_MAX, MAX_EMOJIS, MAX_PHRASES } from "@repo/backend/convex/lib/trackerLists"
import { Icon } from "@/components/ui/icon"
import { Add01Icon, AiMagicIcon, Alert02Icon, Cancel01Icon, Delete02Icon } from "@hugeicons/core-free-icons"

import { CopyLeaderboardLink } from "@/components/app/copy-leaderboard-link"
import { ScrollRow } from "@/components/app/scroll-row"
import { FIELD_ACTION_BELOW_ON_PHONES } from "@/components/app/row-actions"
import { EmojiField, EmojiGlyph, EmojiListField } from "@/components/app/emoji"
import { BackLink } from "@/components/app/links"
import { DangerZone } from "@/components/app/danger-zone"
import { useGuild } from "@/components/app/guild-context"
import { phraseList, reactionsText, trackerLabel } from "@/components/app/leaderboard-view"
import { RolePicker } from "@/components/app/pickers"
import { BackfillDialog, JobStatus, type Tracker } from "@/components/app/trackers/backfill"
import {
  AnnounceEditor,
  ChannelFilterField,
  UnreadableChannels,
  type AnnounceDraft,
} from "@/components/app/trackers/fields"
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
import { Button } from "@/components/ui/button"
import { ChoiceCards } from "@/components/ui/choice-cards"
import { Card, CardAction, CardContent, CardDescription, CardFooter, CardHeader, CardTitle } from "@/components/ui/card"
import { Empty, EmptyContent, EmptyDescription, EmptyHeader, EmptyTitle } from "@/components/ui/empty"
import { Field, FieldContent, FieldDescription, FieldGroup, FieldLabel } from "@/components/ui/field"
import { Input } from "@/components/ui/input"
import { Skeleton } from "@/components/ui/skeleton"
import { Spinner } from "@/components/ui/spinner"
import { Switch } from "@/components/ui/switch"
import { Textarea } from "@/components/ui/textarea"
import { toast } from "@/components/ui/toast"
import { errorMessage } from "@/lib/errors"
import { useDraft } from "@/lib/use-draft"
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
  draft: { name: string; description: string; emoji: string; emojis: string[]; phrases: string[] }
  onWritten: (description: string) => void
}) {
  const { guildId } = useGuild()
  const write = useAction(api.aiHelpers.trackerDescription)
  const [pending, setPending] = React.useState(false)
  const isPhrase = tracker.kind === "phrase"
  const ready = draft.name.trim() && (isPhrase ? draft.phrases.length > 0 : draft.emojis.length > 0)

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
            emojis: isPhrase ? [draft.emoji] : draft.emojis,
            phrases: isPhrase ? draft.phrases : [],
            current: draft.description || undefined,
          })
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

  const isPhrase = tracker.kind === "phrase"
  const sections = [
    { id: "basics", label: "Basics" },
    ...(isPhrase ? [] : [{ id: "access", label: "Who can react" }]),
    { id: "channels", label: "Channels" },
    ...(isPhrase ? [] : [{ id: "announcements", label: "Announcements" }]),
    { id: "past-messages", label: "Past messages" },
    { id: "danger", label: "Danger zone" },
  ]
  const job = jobs?.find((j) => j.trackerId === tracker._id)
  const running = jobs?.some((j) => j.status === "running") ?? false

  return (
    <div className="flex max-w-4xl flex-col gap-6">
      <title>{`${trackerLabel(tracker)} tracker`}</title>
      <TrackerHeader tracker={tracker} running={running} />
      <div className="grid gap-6 lg:grid-cols-[10rem_1fr]">
        <SectionNav sections={sections} />
        <div className="flex min-w-0 flex-col gap-10">
          <BasicsCard tracker={tracker} />
          {!isPhrase && <AccessCard tracker={tracker} />}
          <ChannelsCard tracker={tracker} />
          {!isPhrase && <AnnounceCard tracker={tracker} />}
          <PastMessagesCard tracker={tracker} running={running} job={job} />
          <DangerCard tracker={tracker} />
        </div>
      </div>
    </div>
  )
}

function TrackerHeader({ tracker, running }: { tracker: Tracker; running: boolean }) {
  const { guildId } = useGuild()
  const update = useMutation(api.trackers.update)
  const summary = useQuery(api.trackers.summary, { guildId, trackerId: tracker._id })
  const settings = useQuery(api.guilds.getSettings, { guildId })
  const countFormat = new Intl.NumberFormat()

  const toggle = async (enabled: boolean) => {
    try {
      await update({ guildId, trackerId: tracker._id, enabled })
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
              <Badge variant="outline">{tracker.kind === "phrase" ? "Phrase" : "Emoji reactions"}</Badge>
            </h2>
            <p className="text-sm text-muted-foreground">
              {summary === undefined
                ? " "
                : summary.total === 0
                  ? "Nothing counted yet."
                  : `${countFormat.format(summary.total)} counted all-time, for ${countFormat.format(summary.people)} ${summary.people === 1 ? "person" : "people"}.`}
              {!tracker.enabled && " Counting is off."}
            </p>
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
          <BackfillDialog tracker={tracker} running={running} variant="button" />
          <label className="flex items-center gap-2 border px-3 py-1.5 text-sm">
            <Switch checked={tracker.enabled} onCheckedChange={(enabled) => void toggle(enabled)} />
            Counting
          </label>
        </div>
      </div>
    </div>
  )
}

/** Briefly outline the card a section link jumped to, so it's clear which one it is. */
function flash(id: string) {
  const el = document.getElementById(id)
  if (!el || window.matchMedia("(prefers-reduced-motion: reduce)").matches) return
  el.animate(
    [
      { outline: "2px solid var(--primary)", outlineOffset: "4px" },
      { outline: "2px solid transparent", outlineOffset: "4px" },
    ],
    // Starts once the jump has scrolled it into view.
    { duration: 1200, delay: 150, easing: "ease-out" }
  )
}

/**
 * Links to each card, highlighting the one in view. Wide screens get a list
 * beside the cards; narrower ones get a tab bar that sticks to the top.
 */
function SectionNav({ sections }: { sections: { id: string; label: string }[] }) {
  const [active, setActive] = React.useState(sections[0]?.id)
  /** A tapped section stays chosen while the page jumps to it. */
  const chosen = React.useRef<ReturnType<typeof setTimeout> | undefined>(undefined)
  /** The last section tapped, so the bottom of the page doesn't override it. */
  const tapped = React.useRef<string | undefined>(undefined)
  const ids = sections.map((s) => s.id).join(",")

  // The section in view: the last one whose top has passed under the tab bar,
  // or the last one once the page can't scroll any further.
  React.useEffect(() => {
    const list = ids.split(",")
    let frame = 0
    const update = () => {
      frame = 0
      if (chosen.current) return
      let current = list[0]
      for (const id of list) {
        const el = document.getElementById(id)
        if (el && el.getBoundingClientRect().top <= 120) current = id
      }
      const page = document.scrollingElement
      if (page && page.scrollTop > 0 && page.scrollTop + page.clientHeight >= page.scrollHeight - 2) {
        const mark = tapped.current
        const top = mark ? document.getElementById(mark)?.getBoundingClientRect().top : undefined
        current = mark && top !== undefined && top >= 0 && top < page.clientHeight ? mark : list[list.length - 1]
      }
      setActive(current)
    }
    const onScroll = () => {
      if (!frame) frame = requestAnimationFrame(update)
    }
    onScroll()
    window.addEventListener("scroll", onScroll, { passive: true })
    window.addEventListener("resize", onScroll)
    return () => {
      cancelAnimationFrame(frame)
      clearTimeout(chosen.current)
      window.removeEventListener("scroll", onScroll)
      window.removeEventListener("resize", onScroll)
    }
  }, [ids])

  const go = (id: string) => {
    tapped.current = id
    clearTimeout(chosen.current)
    chosen.current = setTimeout(() => (chosen.current = undefined), 800)
    setActive(id)
    flash(id)
  }

  return (
    <>
      <nav
        aria-label="Sections"
        className="sticky top-0 z-10 -mx-4 min-w-0 border-b bg-background px-4 md:-mx-6 md:px-6 lg:hidden"
      >
        <ScrollRow activeKey={active}>
          <ul className="flex gap-5">
            {sections.map((s) => (
              <li key={s.id} className="flex-none">
                <a
                  href={`#${s.id}`}
                  aria-current={active === s.id ? "location" : undefined}
                  onClick={() => go(s.id)}
                  className={cn(
                    "block py-3 text-sm whitespace-nowrap text-muted-foreground hover:text-foreground",
                    active === s.id && "text-foreground shadow-[inset_0_-2px_0_var(--primary)]"
                  )}
                >
                  {s.label}
                </a>
              </li>
            ))}
          </ul>
        </ScrollRow>
      </nav>
      <nav aria-label="Sections" className="hidden lg:block">
        <ul className="sticky top-6 flex flex-col">
          {sections.map((s) => (
            <li key={s.id}>
              <a
                href={`#${s.id}`}
                aria-current={active === s.id ? "location" : undefined}
                onClick={() => go(s.id)}
                className={cn(
                  "block border-s-2 px-3 py-1.5 text-sm text-muted-foreground hover:text-foreground",
                  active === s.id ? "border-primary bg-muted/50 text-foreground" : "border-transparent"
                )}
              >
                {s.label}
              </a>
            </li>
          ))}
        </ul>
      </nav>
    </>
  )
}

/** Saves a card's changes; shared by every card. */
function useSave(tracker: Tracker, success: string) {
  const { guildId } = useGuild()
  const update = useMutation(api.trackers.update)
  const [pending, setPending] = React.useState(false)
  const save = async (changes: Update) => {
    setPending(true)
    try {
      await update({ guildId, trackerId: tracker._id, ...changes })
      toast.add({ title: success, type: "success" })
    } catch (error) {
      toast.add({ title: "Couldn't save", description: errorMessage(error), type: "error" })
    } finally {
      setPending(false)
    }
  }
  return { save, pending }
}

function SaveFooter({
  dirty,
  pending,
  onReset,
  disabled,
}: {
  dirty: boolean
  pending: boolean
  onReset: () => void
  disabled?: boolean
}) {
  return (
    <CardFooter className="justify-end gap-2">
      {dirty && (
        <Button type="button" variant="ghost" onClick={onReset} disabled={pending}>
          Discard
        </Button>
      )}
      <Button type="submit" disabled={!dirty || pending || disabled}>
        {pending && <Spinner data-icon="inline-start" />}
        Save
      </Button>
    </CardFooter>
  )
}

function BasicsCard({ tracker }: { tracker: Tracker }) {
  const isPhrase = tracker.kind === "phrase"
  const { draft, setDraft, dirty, reset } = useDraft({
    name: tracker.name,
    description: tracker.description ?? "",
    emoji: tracker.emojiDisplay,
    emojis: tracker.emojis.map((e) => e.emojiDisplay),
    phrases: tracker.phrases,
    matchCase: tracker.matchCase,
  })
  const { save, pending } = useSave(tracker, "Saved")
  const phrases = draft.phrases.map((p) => p.trim()).filter(Boolean)
  const invalid =
    !draft.name.trim() ||
    (isPhrase
      ? !draft.emoji.trim() || phrases.length === 0 || phrases.some((p) => p.length < 2)
      : draft.emojis.length === 0)
  const setPhrase = (i: number, phrase: string) =>
    setDraft({ ...draft, phrases: draft.phrases.map((p, j) => (j === i ? phrase : p)) })

  return (
    <Card variant="plain" id="basics" className="scroll-mt-16 lg:scroll-mt-6">
      <form
        onSubmit={(e) => {
          e.preventDefault()
          void save(
            isPhrase
              ? {
                  name: draft.name,
                  description: draft.description,
                  emoji: draft.emoji,
                  phrases,
                  matchCase: draft.matchCase,
                }
              : { name: draft.name, description: draft.description, emojis: draft.emojis }
          )
        }}
        className="flex flex-col gap-6"
      >
        <CardHeader>
          <CardTitle>Basics</CardTitle>
          <CardDescription>
            Its name is also its slash command: renaming {tracker.name} changes /{tracker.key} too.
          </CardDescription>
        </CardHeader>
        <CardContent>
          <FieldGroup>
            <div className={cn("grid gap-4", isPhrase && "sm:grid-cols-[1fr_10rem]")}>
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
              {isPhrase && (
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
                  draft={{ ...draft, phrases }}
                  onWritten={(description) => setDraft({ ...draft, description })}
                />
              </div>
              <Textarea
                id="tracker-description"
                maxLength={DESCRIPTION_MAX}
                value={draft.description}
                onChange={(e) => setDraft({ ...draft, description: e.target.value })}
                placeholder={
                  isPhrase ? "Every time someone can't believe what they just read." : "Thank someone for helping out."
                }
              />
              <FieldDescription>What it&apos;s for. Shown on its leaderboard, here and in Discord.</FieldDescription>
            </Field>
            {!isPhrase && (
              <Field>
                <FieldLabel htmlFor="tracker-emoji">Emoji</FieldLabel>
                <EmojiListField
                  id="tracker-emoji"
                  value={draft.emojis}
                  max={MAX_EMOJIS}
                  onChange={(emojis) => setDraft({ ...draft, emojis })}
                />
                <FieldDescription>
                  Reacting with any of these counts. Someone who uses two of them on the same message still counts once.
                  The first is shown next to its name.
                </FieldDescription>
              </Field>
            )}
            {isPhrase && (
              <>
                <Field>
                  <FieldLabel htmlFor="tracker-phrase-0">{draft.phrases.length > 1 ? "Phrases" : "Phrase"}</FieldLabel>
                  <div className="flex flex-col gap-2">
                    {draft.phrases.map((phrase, i) => (
                      <div key={i} className="flex gap-2">
                        <Input
                          id={`tracker-phrase-${i}`}
                          aria-label={`Phrase ${i + 1}`}
                          maxLength={100}
                          value={phrase}
                          onChange={(e) => setPhrase(i, e.target.value)}
                        />
                        {draft.phrases.length > 1 && (
                          <Button
                            type="button"
                            variant="ghost"
                            size="icon"
                            aria-label={`Remove "${phrase}"`}
                            onClick={() => setDraft({ ...draft, phrases: draft.phrases.filter((_, j) => j !== i) })}
                          >
                            <Icon icon={Cancel01Icon} />
                          </Button>
                        )}
                      </div>
                    ))}
                    {draft.phrases.length < MAX_PHRASES && (
                      <Button
                        type="button"
                        variant="outline"
                        className="w-fit"
                        onClick={() => setDraft({ ...draft, phrases: [...draft.phrases, ""] })}
                      >
                        <Icon icon={Add01Icon} data-icon="inline-start" />
                        Add phrase
                      </Button>
                    )}
                  </div>
                  <FieldDescription>
                    Matches whole words anywhere in a message, once per message, even if it says several of them.
                    &quot;ayo wtf&quot; matches &quot;bro ayo wtf?!&quot; but not &quot;kayo wtf&quot;.
                  </FieldDescription>
                </Field>
                <Field orientation="horizontal">
                  <FieldContent>
                    <FieldLabel htmlFor="tracker-case">Match case</FieldLabel>
                    <FieldDescription>Only count them with this exact capitalization.</FieldDescription>
                  </FieldContent>
                  <Switch
                    id="tracker-case"
                    checked={draft.matchCase}
                    onCheckedChange={(matchCase) => setDraft({ ...draft, matchCase })}
                  />
                </Field>
              </>
            )}
          </FieldGroup>
        </CardContent>
        <SaveFooter dirty={dirty} pending={pending} onReset={reset} disabled={invalid} />
      </form>
    </Card>
  )
}

function AccessCard({ tracker }: { tracker: Tracker }) {
  const { draft, setDraft, dirty, reset } = useDraft({
    access: tracker.access,
    roleIds: tracker.roleIds,
    allowSelf: tracker.allowSelf,
  })
  const { save, pending } = useSave(tracker, "Saved who can react")

  return (
    <Card variant="plain" id="access" className="scroll-mt-16 lg:scroll-mt-6">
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
            <Field>
              <ChoiceCards
                aria-label="Who can react"
                value={draft.access}
                onValueChange={(access) => setDraft({ ...draft, access })}
                options={[
                  { value: "everyone", label: "Everyone", description: "Anyone in the server." },
                  {
                    value: "roles",
                    label: "Managers + roles",
                    description: "Bot managers, plus the roles you pick.",
                    reveal: (
                      <>
                        <RolePicker
                          id="tracker-roles"
                          aria-label="Allowed roles"
                          value={draft.roleIds}
                          onChange={(roleIds) => setDraft({ ...draft, roleIds })}
                        />
                        <FieldDescription>Leave it empty for bot managers only.</FieldDescription>
                      </>
                    ),
                  },
                ]}
              />
            </Field>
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
          </FieldGroup>
        </CardContent>
        <SaveFooter dirty={dirty} pending={pending} onReset={reset} />
      </form>
    </Card>
  )
}

function ChannelsCard({ tracker }: { tracker: Tracker }) {
  const { draft, setDraft, dirty, reset } = useDraft({ mode: tracker.channelMode, ids: tracker.channelIds })
  const { save, pending } = useSave(tracker, "Saved channels")

  return (
    <Card variant="plain" id="channels" className="scroll-mt-16 lg:scroll-mt-6">
      <form
        onSubmit={(e) => {
          e.preventDefault()
          void save({ channelMode: draft.mode, channelIds: draft.mode === "all" ? [] : draft.ids })
        }}
        className="flex flex-col gap-6"
      >
        <CardHeader>
          <CardTitle>Channels</CardTitle>
          <CardDescription>Where it counts.</CardDescription>
        </CardHeader>
        <CardContent className="flex flex-col gap-4">
          <ChannelFilterField mode={draft.mode} ids={draft.ids} onChange={(mode, ids) => setDraft({ mode, ids })} />
          <UnreadableChannels />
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
    template: tracker.announce?.template ?? DEFAULT_ANNOUNCE_TEMPLATE,
    rescindTemplate: tracker.announce?.rescindTemplate ?? DEFAULT_RESCIND_TEMPLATE,
    ping: tracker.announce?.ping ?? false,
    quote: tracker.announce?.quote ?? false,
  }
  const { draft, setDraft, dirty, reset } = useDraft(saved)
  const { save, pending } = useSave(tracker, draft.on ? "Saved announcements" : "Announcements off")
  const invalid = draft.on && (!draft.channelId || !draft.template.trim() || !draft.rescindTemplate.trim())

  return (
    <Card variant="plain" id="announcements" className="scroll-mt-16 lg:scroll-mt-6">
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
            Post in a channel every time a reaction counts, and when someone takes theirs back.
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
                  <AlertDescription>{tracker.announceError}</AlertDescription>
                </Alert>
              )}
              {draft.on && (
                <AnnounceEditor value={draft} onChange={setDraft} emoji={tracker.emojiDisplay} name={tracker.name} />
              )}
            </FieldGroup>
          </CardContent>
        )}
        <SaveFooter dirty={dirty} pending={pending} onReset={reset} disabled={invalid} />
      </form>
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
    <Card variant="plain" id="past-messages" className="scroll-mt-16 lg:scroll-mt-6">
      <CardHeader>
        <CardTitle>Past messages</CardTitle>
        <CardDescription>
          Count {tracker.kind === "phrase" ? `every ${phraseList(tracker.phrases)}` : reactionsText(tracker)} from
          before Otto was watching. Nothing is counted twice, so it&apos;s safe to run again, and it never posts
          announcements.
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
    <DangerZone id="danger" className="scroll-mt-16 lg:scroll-mt-6" description="Delete this tracker and its counts.">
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
