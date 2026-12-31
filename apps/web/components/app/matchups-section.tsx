"use client"

import * as React from "react"
import { useMutation, useQuery } from "convex/react"
import type { FunctionReturnType } from "convex/server"
import { api } from "@repo/backend/convex/_generated/api"
import type { Id } from "@repo/backend/convex/_generated/dataModel"
import { MAX_SECOND_WEIGHT } from "@repo/backend/convex/lib/matchups"
import { Add01Icon, Delete02Icon, PencilEdit01Icon } from "@hugeicons/core-free-icons"

import { DisclosureRow } from "@/components/app/disclosure-row"
import { EmojiGlyph, EmojiText } from "@/components/app/emoji"
import { ErrorBoundary } from "@/components/app/error-boundary"
import { useGuild } from "@/components/app/guild-context"
import { atLimit, ListLimitFooter } from "@/components/app/list-limit"
import { ListRowActions, TITLE } from "@/components/app/list-row"
import { MatchupBoard, MatchupWorth } from "@/components/app/matchup-board"
import { PageSection } from "@/components/app/page-section"
import { ROW_ACTIONS_BELOW_ON_PHONES } from "@/components/app/row-actions"
import type { Tracker } from "@/components/app/trackers/backfill"
import { NameFields } from "@/components/app/trackers/fields"
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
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
import { Field, FieldGroup, FieldLabel } from "@/components/ui/field"
import { Icon } from "@/components/ui/icon"
import { Input } from "@/components/ui/input"
import { Item, ItemContent, ItemDescription, ItemGroup, ItemMedia, ItemTitle } from "@/components/ui/item"
import { Select, SelectContent, SelectGroup, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"
import { Skeleton } from "@/components/ui/skeleton"
import { Spinner } from "@/components/ui/spinner"
import { Switch } from "@/components/ui/switch"
import { toast } from "@/components/ui/toast"
import { track } from "@/lib/analytics"
import { errorMessage } from "@/lib/errors"
import { useNewFromUrl } from "@/lib/open-from-url"
import { useControlledOpen } from "@/lib/use-controlled-open"
import { useKeepWhileLoading } from "@/lib/use-keep-while-loading"
import { useScrollToHash } from "@/lib/use-scroll-to-hash"
import { cn } from "@/lib/utils"

type SavedMatchup = FunctionReturnType<typeof api.matchups.list>[number]
type TrackerId = Id<"trackers">

const NAME_MAX = 32

const BETA = <Badge variant="outline">Beta</Badge>

const SECTION = {
  id: "matchups",
  title: "Matchups",
  badge: BETA,
  intro: "Put two trackers against each other and see which side each member is on.",
}

export function MatchupsSection(props: { trackers: Tracker[] }) {
  return (
    <ErrorBoundary
      context="The matchups section failed"
      fallback={
        <PageSection {...SECTION}>
          <p className="text-sm text-muted-foreground">
            Matchups couldn&apos;t load. Refresh the page to try again. Your trackers still work.
          </p>
        </PageSection>
      }
    >
      <Matchups {...props} />
    </ErrorBoundary>
  )
}

function Matchups({ trackers }: { trackers: Tracker[] }) {
  const { guildId } = useGuild()
  const matchups = useQuery(api.matchups.list, { guildId })
  const limits = useQuery(api.guilds.listLimits, { guildId })
  const tooFewTrackers = trackers.length < 2
  useScrollToHash(matchups !== undefined)
  const full = !!matchups && atLimit(matchups.length, limits?.matchups)
  const [newOpen, setNewOpen] = useNewFromUrl()
  // Asked for a new one (from the command palette) when there can't be one: don't open it later by surprise.
  if (newOpen && (full || tooFewTrackers)) setNewOpen(false)

  return (
    <PageSection {...SECTION}>
      <div className="flex flex-col gap-6">
        {matchups === undefined ? (
          <Skeleton className="h-20" />
        ) : (
          matchups.length > 0 && (
            <ItemGroup>
              {matchups.map((matchup) => (
                <MatchupRow key={matchup._id} matchup={matchup} trackers={trackers} />
              ))}
            </ItemGroup>
          )
        )}
        <div className="flex flex-wrap items-center justify-between gap-4">
          {tooFewTrackers ? (
            <p className="text-sm text-muted-foreground">You need two trackers to make one.</p>
          ) : matchups && matchups.length > 0 ? (
            <ListLimitFooter count={matchups.length} max={limits?.matchups} things="matchups" />
          ) : null}
          <MatchupDialog
            trackers={trackers}
            open={newOpen}
            onOpenChange={setNewOpen}
            trigger={
              <Button variant="outline" disabled={!matchups || full || tooFewTrackers}>
                <Icon icon={Add01Icon} data-icon="inline-start" />
                New matchup
              </Button>
            }
          />
        </div>
      </div>
    </PageSection>
  )
}

function MatchupRow({ matchup, trackers }: { matchup: SavedMatchup; trackers: Tracker[] }) {
  const { guildId } = useGuild()
  const update = useMutation(api.matchups.update)
  const [editing, setEditing] = React.useState(false)
  const [removing, setRemoving] = React.useState(false)

  const toggle = async (enabled: boolean) => {
    try {
      await update({ guildId, matchupId: matchup._id, enabled })
      track("matchup_toggled", { on: enabled })
    } catch (error) {
      toast.add({ title: "Couldn't update", description: errorMessage(error), type: "error" })
    }
  }

  return (
    <Item variant="outline" className="sm:flex-nowrap">
      <ItemMedia>
        <EmojiGlyph display={matchup.emojiDisplay} imageUrl={matchup.emojiImageUrl} className="size-5" />
      </ItemMedia>
      <ItemContent className="min-w-0">
        <ItemTitle className={cn("min-h-5", TITLE)}>
          {matchup.name}
          <Badge variant="secondary" className="max-w-full font-mono">
            <span className="truncate">/{matchup.key}</span>
          </Badge>
          {!matchup.enabled && <Badge variant="outline">Off</Badge>}
        </ItemTitle>
        {matchup.description && <p className="text-sm wrap-anywhere">{matchup.description}</p>}
        <ItemDescription className="line-clamp-none wrap-anywhere">
          {matchup.first.name} vs {matchup.second.name}
        </ItemDescription>
        <div className="text-sm text-muted-foreground empty:hidden">
          <MatchupWorth matchup={matchup} />
        </div>
        {matchup.enabled && matchup.waitingFor.length > 0 && (
          <p className="text-sm wrap-anywhere text-warning">
            Hidden until {matchup.waitingFor.join(" and ")} {matchup.waitingFor.length === 1 ? "is" : "are"} back on.
          </p>
        )}
      </ItemContent>
      <ListRowActions
        name={matchup.name}
        className={ROW_ACTIONS_BELOW_ON_PHONES}
        buttons={[{ label: "Edit", icon: PencilEdit01Icon, onSelect: () => setEditing(true) }]}
        more={[{ label: "Delete", icon: Delete02Icon, onSelect: () => setRemoving(true), destructive: true }]}
      >
        <Switch
          checked={matchup.enabled}
          onCheckedChange={(enabled) => void toggle(enabled)}
          aria-label={matchup.name}
        />
      </ListRowActions>
      <MatchupDialog trackers={trackers} matchup={matchup} open={editing} onOpenChange={setEditing} />
      <RemoveMatchup matchup={matchup} open={removing} onOpenChange={setRemoving} />
    </Item>
  )
}

type Draft = {
  /** Null until someone types one: until then it follows the two trackers. */
  name: string | null
  emoji: string
  description: string
  first: TrackerId | null
  second: TrackerId | null
  worth: string
}

const BLANK_DRAFT: Draft = { name: null, emoji: "🆚", description: "", first: null, second: null, worth: "1" }

const draftOf = (matchup: SavedMatchup): Draft => ({
  name: matchup.name,
  emoji: matchup.emojiDisplay,
  description: matchup.description ?? "",
  first: matchup.firstTrackerId,
  second: matchup.secondTrackerId,
  worth: String(matchup.secondWeight),
})

function MatchupDialog({
  trackers,
  matchup,
  trigger,
  ...control
}: {
  trackers: Tracker[]
  matchup?: SavedMatchup
  trigger?: React.ReactElement
  open?: boolean
  onOpenChange?: (open: boolean) => void
}) {
  const { guildId } = useGuild()
  const create = useMutation(api.matchups.create)
  const update = useMutation(api.matchups.update)
  const [open, setOpen] = useControlledOpen(control)
  const [draft, setDraft] = React.useState(BLANK_DRAFT)
  const [pending, setPending] = React.useState(false)

  const [filledFor, setFilledFor] = React.useState(false)
  if (open !== filledFor) {
    setFilledFor(open)
    if (open) setDraft(matchup ? draftOf(matchup) : BLANK_DRAFT)
  }

  const first = trackers.find((t) => t._id === draft.first)
  const second = trackers.find((t) => t._id === draft.second)
  const suggested = first && second ? `${first.name} vs ${second.name}` : ""
  const name = draft.name ?? (suggested.length <= NAME_MAX ? suggested : "")
  const secondWeight = Number(draft.worth)
  const validWorth = Number.isInteger(secondWeight) && secondWeight >= 1 && secondWeight <= MAX_SECOND_WEIGHT
  const worthProblem = validWorth ? null : `Enter a whole number from 1 to ${MAX_SECOND_WEIGHT}.`
  const unnamed = !name.trim() && (draft.name !== null || !!suggested)
  const nameProblem = unnamed ? "Give it a name." : null
  const missing = first && second ? (worthProblem ?? nameProblem) : "Pick two trackers."
  const id = matchup?._id ?? "new-matchup"

  const submit = async (event: React.FormEvent) => {
    event.preventDefault()
    if (!first || !second || missing) return
    setPending(true)
    const fields = {
      guildId,
      name,
      description: draft.description,
      emoji: draft.emoji,
      firstTrackerId: first._id,
      secondTrackerId: second._id,
      secondWeight,
    }
    try {
      if (matchup) await update({ ...fields, matchupId: matchup._id })
      else await create(fields)
      track(matchup ? "matchup_edited" : "matchup_created", { weighted: secondWeight > 1 })
      toast.add({ title: matchup ? "Saved" : "Matchup added", type: "success" })
      setOpen(false)
    } catch (error) {
      toast.add({ title: "Couldn't save", description: errorMessage(error), type: "error" })
    } finally {
      setPending(false)
    }
  }

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      {trigger && <DialogTrigger render={trigger} />}
      <DialogContent anchor="top" className="sm:max-w-4xl">
        <form onSubmit={submit} className="flex min-w-0 flex-col gap-6">
          <DialogHeader>
            {matchup ? (
              <DialogTitle className="wrap-break-word">Edit {matchup.name}</DialogTitle>
            ) : (
              <div className="flex flex-wrap items-center gap-2 pe-8">
                <DialogTitle>New matchup</DialogTitle>
                {BETA}
              </div>
            )}
            <DialogDescription>Both trackers keep counting as usual. This only compares them.</DialogDescription>
          </DialogHeader>
          <div className="grid grid-cols-1 gap-8 md:grid-cols-2">
            <FieldGroup>
              <div className="grid grid-cols-1 items-end gap-x-3 gap-y-6 sm:grid-cols-[minmax(0,1fr)_auto_minmax(0,1fr)]">
                <TrackerSelect
                  id={`${id}-first`}
                  label="First side"
                  trackers={trackers}
                  value={draft.first}
                  taken={draft.second}
                  onChange={(value) => setDraft({ ...draft, first: value })}
                />
                <span className="hidden h-8 items-center text-sm text-muted-foreground sm:flex">vs</span>
                <TrackerSelect
                  id={`${id}-second`}
                  label="Second side"
                  trackers={trackers}
                  value={draft.second}
                  taken={draft.first}
                  onChange={(value) => setDraft({ ...draft, second: value })}
                />
              </div>
              <div className="flex flex-col">
                <DisclosureRow
                  label="Worth"
                  value={
                    first && second && secondWeight > 1 ? (
                      <MatchupWorth matchup={{ first, second, secondWeight }} />
                    ) : (
                      "Both sides count the same"
                    )
                  }
                  problem={worthProblem}
                >
                  <div className="flex flex-wrap items-center gap-2 text-sm">
                    <label htmlFor={`${id}-worth`} className="flex items-center gap-1.5">
                      Each {second ? <TrackerIcon tracker={second} /> : "second-side point"} counts as
                    </label>
                    <Input
                      id={`${id}-worth`}
                      type="number"
                      inputMode="numeric"
                      min={1}
                      max={MAX_SECOND_WEIGHT}
                      className="w-20"
                      value={draft.worth}
                      aria-invalid={!!worthProblem}
                      onChange={(e) => setDraft({ ...draft, worth: e.target.value })}
                    />
                    {first && <TrackerIcon tracker={first} />}
                  </div>
                </DisclosureRow>
                <DisclosureRow
                  label="Name"
                  value={
                    name.trim() ? (
                      <span className="wrap-break-word">
                        <EmojiText text={`${draft.emoji} ${name}`} />
                      </span>
                    ) : (
                      "Uses both trackers' names"
                    )
                  }
                  problem={nameProblem}
                >
                  <NameFields
                    idPrefix={id}
                    name={name}
                    onNameChange={(next) => setDraft({ ...draft, name: next })}
                    placeholder="Dogs vs Cats"
                    icon={draft.emoji}
                    onIconChange={(emoji) => setDraft({ ...draft, emoji })}
                  />
                </DisclosureRow>
                <DisclosureRow
                  label="Description"
                  value={<span className="wrap-break-word">{draft.description.trim() || "None"}</span>}
                >
                  <Input
                    id={`${id}-description`}
                    aria-label="Description"
                    value={draft.description}
                    maxLength={200}
                    onChange={(e) => setDraft({ ...draft, description: e.target.value })}
                  />
                </DisclosureRow>
              </div>
            </FieldGroup>
            <div className="flex min-w-0 flex-col gap-4">
              <h3 className="trim-y text-sm font-medium">All-time preview</h3>
              {first && second ? (
                <Preview first={first} second={second} secondWeight={validWorth ? secondWeight : 1} />
              ) : (
                <p className="text-sm text-muted-foreground">Where everyone stands shows up here.</p>
              )}
            </div>
          </div>
          <DialogFooter className="sm:items-center">
            {missing && <p className="text-sm text-muted-foreground max-sm:order-last sm:me-auto">{missing}</p>}
            <Button type="submit" disabled={pending || !!missing}>
              {pending && <Spinner data-icon="inline-start" />}
              {matchup ? "Save" : "Add matchup"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}

function TrackerIcon({ tracker }: { tracker: Tracker }) {
  return <EmojiGlyph display={tracker.emojiDisplay} imageUrl={tracker.emojiImageUrl} className="size-4" />
}

function TrackerSelect({
  id,
  label,
  trackers,
  value,
  taken,
  onChange,
}: {
  id: string
  label: string
  trackers: Tracker[]
  value: TrackerId | null
  taken: TrackerId | null
  onChange: (value: TrackerId) => void
}) {
  const items = trackers.map((t) => ({
    value: t._id,
    label: (
      <>
        <TrackerIcon tracker={t} />
        <span className="truncate">{t.name}</span>
      </>
    ),
  }))
  return (
    <Field>
      <FieldLabel htmlFor={id}>{label}</FieldLabel>
      <Select items={items} value={value} onValueChange={(next) => next && onChange(next)}>
        <SelectTrigger id={id} className="w-full min-w-0">
          <SelectValue placeholder="Pick one" />
        </SelectTrigger>
        <SelectContent>
          <SelectGroup>
            {items.map((item) => (
              <SelectItem key={item.value} value={item.value} disabled={item.value === taken}>
                {item.label}
              </SelectItem>
            ))}
          </SelectGroup>
        </SelectContent>
      </Select>
    </Field>
  )
}

const side = ({ key, name, emojiDisplay, emojiImageUrl }: Tracker) => ({ key, name, emojiDisplay, emojiImageUrl })

function Preview({ first, second, secondWeight }: { first: Tracker; second: Tracker; secondWeight: number }) {
  const { guildId } = useGuild()
  const latest = useQuery(api.matchups.preview, {
    guildId,
    firstTrackerId: first._id,
    secondTrackerId: second._id,
    secondWeight,
  })
  const shown = useKeepWhileLoading(latest, { first, second, secondWeight })
  if (!shown.data) return <Skeleton className="h-72" />
  return (
    <MatchupBoard
      board={{
        ...shown.data,
        matchup: {
          key: "preview",
          name: "Preview",
          description: undefined,
          emojiDisplay: "🆚",
          emojiImageUrl: undefined,
          secondWeight: shown.shownFor.secondWeight,
          first: side(shown.shownFor.first),
          second: side(shown.shownFor.second),
        },
      }}
    />
  )
}

function RemoveMatchup({
  matchup,
  open,
  onOpenChange,
}: {
  matchup: SavedMatchup
  open: boolean
  onOpenChange: (open: boolean) => void
}) {
  const { guildId } = useGuild()
  const remove = useMutation(api.matchups.remove)
  return (
    <AlertDialog open={open} onOpenChange={onOpenChange}>
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>Delete {matchup.name}?</AlertDialogTitle>
          <AlertDialogDescription>
            Its leaderboard and /{matchup.key} go away. {matchup.first.name} and {matchup.second.name} keep all their
            counts.
          </AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel>Cancel</AlertDialogCancel>
          <AlertDialogAction
            variant="destructive"
            onClick={async () => {
              try {
                await remove({ guildId, matchupId: matchup._id })
                track("matchup_deleted")
                toast.add({ title: `Deleted ${matchup.name}`, type: "success" })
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
