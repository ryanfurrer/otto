"use client"

import * as React from "react"
import Link from "next/link"
import { useMutation, useQuery } from "convex/react"
import { api } from "@repo/backend/convex/_generated/api"
import type { Id } from "@repo/backend/convex/_generated/dataModel"
import type { FunctionReturnType } from "convex/server"
import { Icon } from "@/components/ui/icon"
import {
  Add01Icon,
  Alert02Icon,
  Delete02Icon,
  InformationCircleIcon,
  PencilEdit01Icon,
  RankingIcon,
  TallyFiveIcon,
  TimeQuarterPassIcon,
  AlertCircleIcon,
  CheckmarkCircle02Icon,
  ViewOffSlashIcon,
} from "@hugeicons/core-free-icons"

import { EmojiField, EmojiGlyph } from "@/components/app/emoji"
import { trackerLabel } from "@/components/app/leaderboard-view"
import { useGuild } from "@/components/app/guild-context"
import { ChannelPicker, ChannelSelect, RolePicker } from "@/components/app/pickers"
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
import { Textarea } from "@/components/ui/textarea"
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
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip"
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group"
import { errorMessage } from "@/lib/errors"
import {
  ANNOUNCE_PLACEHOLDERS,
  ANNOUNCE_TEMPLATE_MAX,
  DEFAULT_ANNOUNCE_TEMPLATE,
  DEFAULT_RESCIND_TEMPLATE,
  ordinal,
  renderAnnouncement,
} from "@repo/backend/convex/lib/announce"

type Tracker = FunctionReturnType<typeof api.trackers.list>[number]
type Job = FunctionReturnType<typeof api.backfill.latest>[number]
type Range = "30d" | "90d" | "1y" | "all"

const RANGES: { value: Range; label: string }[] = [
  { value: "30d", label: "30 days" },
  { value: "90d", label: "90 days" },
  { value: "1y", label: "1 year" },
  { value: "all", label: "All time" },
]

export default function TrackersPage() {
  const { guildId, roleName, channelName } = useGuild()
  const trackers = useQuery(api.trackers.list, { guildId })
  const jobs = useQuery(api.backfill.latest, { guildId })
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
        <div className="flex max-w-prose flex-col gap-1 text-sm text-muted-foreground">
          <p>
            Trackers decide what gets counted. <span className="text-foreground">Reaction trackers</span> give a
            message&apos;s author a point for each person who reacts with their emoji.{" "}
            <span className="text-foreground">Phrase trackers</span> give a point for each message that says
            their phrase.
          </p>
          <p>
            Otto only counts in channels it can see. Discord doesn&apos;t tell Otto about channels hidden from it,
            so they don&apos;t show up anywhere here.
          </p>
          <p>
            See who&apos;s winning on{" "}
            <Link href={`/g/${guildId}/leaderboards`} className="text-foreground underline underline-offset-4">
              Leaderboards
            </Link>
            .
          </p>
        </div>
        <TrackerDialog
          trigger={
            <Button>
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
            <EmptyDescription>Create one to start counting reactions or phrases.</EmptyDescription>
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
                  {tracker.kind === "reaction" && tracker.allowSelf && (
                    <Badge variant="outline">Self-reactions count</Badge>
                  )}
                  {tracker.kind === "phrase" && tracker.matchCase && <Badge variant="outline">Exact case</Badge>}
                  {!tracker.enabled && <Badge variant="outline">Off</Badge>}
                </ItemTitle>
                <ItemDescription>
                  {tracker.kind === "phrase"
                    ? `Counts messages that say "${tracker.phrase}"`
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
                </ItemDescription>
                {tracker.announce && (
                  <p className="text-sm text-muted-foreground">
                    Announces in {channelName(tracker.announce.channelId)}
                    {tracker.announce.ping ? " (pings)" : ""}
                  </p>
                )}
                {tracker.announceError && (
                  <p className="flex items-start gap-1.5 text-sm text-warning">
                    <Icon icon={Alert02Icon} className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
                    {tracker.announceError}
                  </p>
                )}
                <JobStatus job={jobs?.find((j) => j.trackerId === tracker._id)} />
              </ItemContent>
              <ItemActions>
                <Tooltip>
                  <TooltipTrigger
                    render={
                      <Button
                        variant="ghost"
                        size="icon"
                        aria-label={`${tracker.name} leaderboard`}
                        render={
                          <Link
                            href={`/g/${guildId}/leaderboards?tracker=${encodeURIComponent(tracker.key)}`}
                          />
                        }
                      />
                    }
                  >
                    <Icon icon={RankingIcon} />
                  </TooltipTrigger>
                  <TooltipContent>View leaderboard</TooltipContent>
                </Tooltip>
                <BackfillDialog
                  tracker={tracker}
                  running={jobs?.some((j) => j.status === "running") ?? false}
                />
                <Switch
                  checked={tracker.enabled}
                  onCheckedChange={(checked) => void toggle(tracker, checked)}
                  aria-label={`${tracker.name} enabled`}
                />
                <TrackerDialog
                  tracker={tracker}
                  trigger={
                    <Button variant="ghost" size="icon" aria-label={`Edit ${tracker.name}`}>
                      <Icon icon={PencilEdit01Icon} />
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
  const startBackfill = useMutation(api.backfill.start)
  const [form, setForm] = React.useState(() => initialForm(tracker))
  const [notify, setNotify] = React.useState(NOTIFY_DEFAULT)
  const isPhrase = form.kind === "phrase"

  const submit = async (event: React.FormEvent) => {
    event.preventDefault()
    setPending(true)
    const {
      kind,
      backfill,
      phrase,
      matchCase,
      access,
      roleIds,
      allowSelf,
      channelMode,
      channelIds,
      announceOn,
      announceChannelId,
      announceTemplate,
      announceRescindTemplate,
      announcePing,
      ...common
    } = form
    const channels = { channelMode, channelIds: channelMode === "all" ? [] : channelIds }
    const fields =
      kind === "phrase"
        ? { ...common, ...channels, phrase, matchCase }
        : { ...common, ...channels, access, roleIds, allowSelf }
    const announce =
      announceOn && announceChannelId
        ? {
            channelId: announceChannelId,
            template: announceTemplate,
            rescindTemplate: announceRescindTemplate,
            ping: announcePing,
          }
        : null
    const label = trackerLabel({ name: form.name, emojiDisplay: form.emoji })
    try {
      if (tracker) {
        await update({ guildId, trackerId: tracker._id, ...fields, ...(kind === "reaction" ? { announce } : {}) })
        toast.add({ title: `Saved ${label}`, type: "success" })
      } else {
        const created = await create({ guildId, kind, ...fields })
        if (kind === "reaction" && announce) {
          await update({ guildId, trackerId: created._id, announce }).catch((error) =>
            toast.add({ title: "Couldn't turn on announcements", description: errorMessage(error), type: "error" }),
          )
        }
        toast.add({ title: `Created ${label}`, type: "success" })
        if (backfill !== "none") {
          await startBackfill({ guildId, trackerId: created._id, range: backfill, ...notifyArgs(notify) }).catch((error) =>
            toast.add({ title: "Couldn't count past messages", description: errorMessage(error), type: "error" }),
          )
        }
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
        if (next) {
          setForm(initialForm(tracker))
          setNotify(NOTIFY_DEFAULT)
        }
        setOpen(next)
      }}
    >
      <DialogTrigger render={trigger} />
      <DialogContent>
        <form onSubmit={submit} className="flex flex-col gap-6">
          <DialogHeader>
            <DialogTitle>{tracker ? `Edit ${trackerLabel(tracker)}` : "New tracker"}</DialogTitle>
            <DialogDescription>
              {isPhrase
                ? "Members earn a point for each message that says this phrase."
                : "Members earn a point when someone reacts to their message with this emoji."}
            </DialogDescription>
          </DialogHeader>
          <FieldGroup>
            {!tracker && (
              <Field>
                <FieldLabel>Count</FieldLabel>
                <ToggleGroup
                  variant="outline"
                  value={[form.kind]}
                  onValueChange={(value) => {
                    const kind = value[0] as "reaction" | "phrase" | undefined
                    if (kind) setForm({ ...form, kind, emoji: form.emoji || (kind === "phrase" ? "💬" : "") })
                  }}
                >
                  <ToggleGroupItem value="reaction">Emoji reactions</ToggleGroupItem>
                  <ToggleGroupItem value="phrase">A phrase</ToggleGroupItem>
                </ToggleGroup>
              </Field>
            )}
            <Field>
              <FieldLabel htmlFor="tracker-name">Name</FieldLabel>
              <Input
                id="tracker-name"
                required
                maxLength={32}
                value={form.name}
                onChange={(e) => setForm({ ...form, name: e.target.value })}
                placeholder={isPhrase ? "Ayo WTF" : "Kudos"}
              />
            </Field>
            {isPhrase && (
              <Field>
                <FieldLabel htmlFor="tracker-phrase">Phrase</FieldLabel>
                <Input
                  id="tracker-phrase"
                  required
                  minLength={2}
                  maxLength={100}
                  value={form.phrase}
                  onChange={(e) => setForm({ ...form, phrase: e.target.value })}
                  placeholder="ayo wtf"
                />
                <FieldDescription>
                  Matches whole words anywhere in a message, once per message. &quot;ayo wtf&quot; matches
                  &quot;bro ayo wtf?!&quot; but not &quot;kayo wtf&quot;.
                </FieldDescription>
              </Field>
            )}
            <Field>
              <FieldLabel htmlFor="tracker-emoji">Emoji</FieldLabel>
              <EmojiField id="tracker-emoji" value={form.emoji} onChange={(emoji) => setForm({ ...form, emoji })} />
              {isPhrase && <FieldDescription>Shown next to its name.</FieldDescription>}
            </Field>
            {isPhrase ? (
              <Field orientation="horizontal">
                <FieldContent>
                  <FieldLabel htmlFor="tracker-case">Match case</FieldLabel>
                  <FieldDescription>Only count it with this exact capitalization.</FieldDescription>
                </FieldContent>
                <Switch
                  id="tracker-case"
                  checked={form.matchCase}
                  onCheckedChange={(matchCase) => setForm({ ...form, matchCase })}
                />
              </Field>
            ) : (
              <ReactionFields form={form} setForm={setForm} />
            )}
            {!isPhrase && <AnnounceFields form={form} setForm={setForm} />}
            <ChannelFields form={form} setForm={setForm} />
            {!tracker && (
              <Field>
                <FieldLabel>Count past messages</FieldLabel>
                <ToggleGroup
                  variant="outline"
                  value={[form.backfill]}
                  onValueChange={(value) => {
                    const backfill = value[0] as Range | "none" | undefined
                    if (backfill) setForm({ ...form, backfill })
                  }}
                  className="flex-wrap"
                >
                  <ToggleGroupItem value="none">No</ToggleGroupItem>
                  {RANGES.map((r) => (
                    <ToggleGroupItem key={r.value} value={r.value}>
                      {r.label}
                    </ToggleGroupItem>
                  ))}
                </ToggleGroup>
                <FieldDescription>Start the leaderboard with what members already said or reacted.</FieldDescription>
                {form.backfill === "all" && <AllTimeNotice />}
              </Field>
            )}
            {!tracker && form.backfill !== "none" && <NotifyField value={notify} onChange={setNotify} />}
          </FieldGroup>
          <DialogFooter>
            <Button
              type="submit"
              disabled={
                pending ||
                !form.name.trim() ||
                !form.emoji.trim() ||
                (isPhrase && form.phrase.trim().length < 2) ||
                (form.channelMode !== "all" && form.channelIds.length === 0) ||
                (!isPhrase &&
                  form.announceOn &&
                  (!form.announceChannelId || !form.announceTemplate.trim() || !form.announceRescindTemplate.trim())) ||
                (!tracker && form.backfill !== "none" && !notifyReady(notify))
              }
            >
              {pending && <Spinner data-icon="inline-start" />}
              {tracker ? "Save" : "Create"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}

type Form = ReturnType<typeof initialForm>

/** Who can react and self-reactions: reaction trackers only. */
function ReactionFields({ form, setForm }: { form: Form; setForm: (form: Form) => void }) {
  return (
    <>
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
    </>
  )
}

function initialForm(tracker?: Tracker) {
  return {
    kind: (tracker?.kind ?? "reaction") as "reaction" | "phrase",
    phrase: tracker?.phrase ?? "",
    matchCase: tracker?.matchCase ?? false,
    backfill: "none" as Range | "none",
    name: tracker?.name ?? "",
    emoji: tracker?.emojiDisplay ?? "",
    access: (tracker?.access ?? "everyone") as "everyone" | "roles",
    roleIds: tracker?.roleIds ?? [],
    allowSelf: tracker?.allowSelf ?? false,
    channelMode: (tracker?.channelMode ?? "all") as "all" | "only" | "except",
    channelIds: tracker?.channelIds ?? [],
    announceOn: Boolean(tracker?.announce),
    announceChannelId: tracker?.announce?.channelId ?? (null as string | null),
    announceTemplate: tracker?.announce?.template ?? DEFAULT_ANNOUNCE_TEMPLATE,
    announceRescindTemplate: tracker?.announce?.rescindTemplate ?? DEFAULT_RESCIND_TEMPLATE,
    announcePing: tracker?.announce?.ping ?? false,
  }
}

/** Posting in a channel every time a reaction counts: reaction trackers only. */
function AnnounceFields({ form, setForm }: { form: Form; setForm: (form: Form) => void }) {
  const { channelName } = useGuild()
  const sample = {
    emoji: form.emoji || "🙌",
    name: form.name || "Kudos",
    target: "@Sam",
    reactor: "@Maya",
    count: ordinal(12),
    link: form.announceChannelId ? `${channelName(form.announceChannelId)} › message` : "#general › message",
  }

  return (
    <>
      <Field orientation="horizontal">
        <FieldContent>
          <FieldLabel htmlFor="tracker-announce">Announce each one</FieldLabel>
          <FieldDescription>
            Post in a channel every time a reaction counts, and when someone takes theirs back.
          </FieldDescription>
        </FieldContent>
        <Switch
          id="tracker-announce"
          checked={form.announceOn}
          onCheckedChange={(announceOn) => setForm({ ...form, announceOn })}
        />
      </Field>
      {form.announceOn && (
        <>
          <Field>
            <FieldLabel htmlFor="tracker-announce-channel">Post in</FieldLabel>
            <ChannelSelect
              id="tracker-announce-channel"
              value={form.announceChannelId}
              onChange={(announceChannelId) => setForm({ ...form, announceChannelId })}
            />
          </Field>
          <TemplateField
            id="tracker-announce-message"
            label="When a reaction counts"
            value={form.announceTemplate}
            onChange={(announceTemplate) => setForm({ ...form, announceTemplate })}
            sample={sample}
          />
          <TemplateField
            id="tracker-announce-rescind"
            label="When someone takes theirs back"
            value={form.announceRescindTemplate}
            onChange={(announceRescindTemplate) => setForm({ ...form, announceRescindTemplate })}
            sample={{ ...sample, count: ordinal(11) }}
          />
          <Field orientation="horizontal">
            <FieldContent>
              <FieldLabel htmlFor="tracker-announce-ping">Ping them</FieldLabel>
              <FieldDescription>
                Notify the person who got the point. Off, their name still shows, just without a notification.
              </FieldDescription>
            </FieldContent>
            <Switch
              id="tracker-announce-ping"
              checked={form.announcePing}
              onCheckedChange={(announcePing) => setForm({ ...form, announcePing })}
            />
          </Field>
        </>
      )}
    </>
  )
}

/** An announcement message: placeholder buttons that insert at the cursor, and a preview. */
function TemplateField({
  id,
  label,
  value,
  onChange,
  sample,
}: {
  id: string
  label: string
  value: string
  onChange: (value: string) => void
  sample: Parameters<typeof renderAnnouncement>[1]
}) {
  const ref = React.useRef<HTMLTextAreaElement>(null)

  const insert = (placeholder: string) => {
    const el = ref.current
    const text = `{${placeholder}}`
    if (!el) return onChange((value + text).slice(0, ANNOUNCE_TEMPLATE_MAX))
    const start = el.selectionStart ?? value.length
    const end = el.selectionEnd ?? start
    onChange((value.slice(0, start) + text + value.slice(end)).slice(0, ANNOUNCE_TEMPLATE_MAX))
    requestAnimationFrame(() => {
      el.focus()
      el.setSelectionRange(start + text.length, start + text.length)
    })
  }

  return (
    <Field>
      <FieldLabel htmlFor={id}>{label}</FieldLabel>
      <Textarea
        ref={ref}
        id={id}
        rows={2}
        maxLength={ANNOUNCE_TEMPLATE_MAX}
        value={value}
        onChange={(e) => onChange(e.target.value)}
      />
      <div className="flex flex-wrap gap-1.5">
        {ANNOUNCE_PLACEHOLDERS.map((p) => (
          <Tooltip key={p.key}>
            <TooltipTrigger
              render={
                <Button type="button" variant="outline" size="xs" className="font-mono" onClick={() => insert(p.key)} />
              }
            >
              {`{${p.key}}`}
            </TooltipTrigger>
            <TooltipContent>Insert {p.description}</TooltipContent>
          </Tooltip>
        ))}
      </div>
      <div className="border bg-muted/40 px-3 py-2 text-sm">
        <span className="text-xs text-muted-foreground">Preview</span>
        <p className="break-words whitespace-pre-wrap">{withBold(renderAnnouncement(value, sample))}</p>
      </div>
    </Field>
  )
}

/** Discord's **bold**, for the announcement preview. */
function withBold(text: string) {
  return text.split(/(\*\*[^*]+\*\*)/g).map((part, i) =>
    part.startsWith("**") && part.endsWith("**") && part.length > 4 ? (
      <strong key={i} className="font-semibold">
        {part.slice(2, -2)}
      </strong>
    ) : (
      part
    ),
  )
}

/** Where the tracker counts. */
function ChannelFields({ form, setForm }: { form: Form; setForm: (form: Form) => void }) {
  return (
    <Field>
      <FieldLabel>Channels</FieldLabel>
      <ToggleGroup
        variant="outline"
        value={[form.channelMode]}
        onValueChange={(value) => {
          const channelMode = value[0] as Form["channelMode"] | undefined
          if (channelMode) setForm({ ...form, channelMode })
        }}
        className="flex-wrap"
      >
        <ToggleGroupItem value="all">All channels</ToggleGroupItem>
        <ToggleGroupItem value="only">Only these</ToggleGroupItem>
        <ToggleGroupItem value="except">All except these</ToggleGroupItem>
      </ToggleGroup>
      {form.channelMode !== "all" && (
        <ChannelPicker
          id="tracker-channels"
          value={form.channelIds}
          onChange={(channelIds) => setForm({ ...form, channelIds })}
        />
      )}
      <FieldDescription>
        {form.channelMode === "all"
          ? "Counts everywhere Otto can read."
          : "A category covers every channel in it, including new ones. Threads and forum posts follow their channel. Changing this keeps counts already made."}{" "}
        Channels hidden from Otto don&apos;t show up here, and nothing in them is counted.
      </FieldDescription>
    </Field>
  )
}

/**
 * Channels Otto can see but can't read the history of. Channels hidden from
 * Otto entirely aren't listed: Discord doesn't tell Otto they exist.
 */
function UnreadableChannels() {
  const { resources } = useGuild()
  const hidden = (resources?.allChannels ?? []).filter((c) => !c.readable && c.type !== 4)
  if (hidden.length === 0) return null
  const shown = hidden.slice(0, 6).map((c) => `#${c.name}`)
  const list = hidden.length > shown.length ? `${shown.join(", ")} and ${hidden.length - shown.length} more` : shown.join(", ")
  return (
    <Alert variant="warning">
      <Icon icon={ViewOffSlashIcon} />
      <AlertTitle>
        Otto can&apos;t read {hidden.length} channel{hidden.length === 1 ? "" : "s"}
      </AlertTitle>
      <AlertDescription>
        Reactions and phrases in {list} aren&apos;t counted. To count them, give Otto&apos;s role View Channel and
        Read Message History there. If they&apos;re private on purpose, you can ignore this.
      </AlertDescription>
    </Alert>
  )
}

function DeleteTracker({ tracker }: { tracker: Tracker }) {
  const { guildId } = useGuild()
  const remove = useMutation(api.trackers.remove)
  return (
    <AlertDialog>
      <AlertDialogTrigger
        render={
          <Button variant="ghost" size="icon" aria-label={`Delete ${tracker.name}`}>
            <Icon icon={Delete02Icon} />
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

const countFormat = new Intl.NumberFormat()

/** Progress of the tracker's latest "count past messages" job, if it's worth showing. */
function JobStatus({ job }: { job: Job | undefined }) {
  const { guildId } = useGuild()
  const cancel = useMutation(api.backfill.cancel)
  const [openedAt] = React.useState(() => Date.now())
  if (!job) return null
  const found = `${countFormat.format(job.counted)} found in ${countFormat.format(job.scanned)} messages`

  if (job.status === "running") {
    return (
      <div className="flex flex-wrap items-center gap-2 pt-1 text-sm">
        <Spinner className="size-3.5" />
        <span>
          Counting past messages: {found}
          {job.currentChannel && (
            <span className="text-muted-foreground">
              {" "}
              (#{job.currentChannel}, channel {job.channelIndex + 1} of {job.channelCount})
            </span>
          )}
        </span>
        <Button
          variant="link"
          size="sm"
          className="h-auto p-0"
          onClick={() => cancel({ guildId, backfillId: job._id }).catch(() => {})}
        >
          Cancel
        </Button>
      </div>
    )
  }
  // Results stay up for a day, then the row goes back to normal.
  if (!job.finishedAt || openedAt - job.finishedAt > 24 * 60 * 60 * 1000) return null
  if (job.status === "failed") {
    return (
      <div className="flex flex-col gap-0.5 pt-1 text-sm">
        <p className="flex items-center gap-1.5 text-destructive">
          <Icon icon={AlertCircleIcon} className="size-3.5 shrink-0" />
          <span>Counting past messages failed: {job.error}</span>
        </p>
        {job.alertError && <p className="text-muted-foreground">{job.alertError}</p>}
      </div>
    )
  }
  return (
    <p className="flex items-center gap-1.5 pt-1 text-sm text-muted-foreground">
      {job.status === "done" && <Icon icon={CheckmarkCircle02Icon} className="size-3.5 shrink-0 text-success" />}
      <span>
        {job.status === "cancelled" ? "Stopped counting past messages" : "Counted past messages"} ({found})
        {job.skipped.length > 0 && <>. Skipped {channelList(job.skipped)} (no access)</>}
        {job.alertError && <>. {job.alertError}</>}
      </span>
    </p>
  )
}

/** "#a, #b, #c and 4 more" */
function channelList(names: string[], max = 5) {
  const shown = names.slice(0, max).map((c) => `#${c}`).join(", ")
  return names.length > max ? `${shown} and ${names.length - max} more` : shown
}

type Notify = { notify: "dm" | "channel" | "off"; channelId: string | null }
const NOTIFY_DEFAULT: Notify = { notify: "dm", channelId: null }

const notifyReady = (n: Notify) => n.notify !== "channel" || n.channelId !== null

function notifyArgs(n: Notify) {
  return { notify: n.notify, notifyChannelId: n.notify === "channel" ? (n.channelId ?? undefined) : undefined }
}

/** How to say a "count past messages" job is done. */
function NotifyField({ value, onChange }: { value: Notify; onChange: (value: Notify) => void }) {
  return (
    <Field>
      <FieldLabel>When it&apos;s done</FieldLabel>
      <ToggleGroup
        variant="outline"
        value={[value.notify]}
        onValueChange={(next) => next[0] && onChange({ ...value, notify: next[0] as Notify["notify"] })}
        className="flex-wrap"
      >
        <ToggleGroupItem value="dm">DM me</ToggleGroupItem>
        <ToggleGroupItem value="channel">Post in a channel</ToggleGroupItem>
        <ToggleGroupItem value="off">Don&apos;t notify</ToggleGroupItem>
      </ToggleGroup>
      {value.notify === "channel" && (
        <ChannelSelect
          id="notify-channel"
          value={value.channelId}
          onChange={(channelId) => onChange({ ...value, channelId })}
        />
      )}
    </Field>
  )
}

function BackfillDialog({ tracker, running }: { tracker: Tracker; running: boolean }) {
  const { guildId } = useGuild()
  const start = useMutation(api.backfill.start)
  const [open, setOpen] = React.useState(false)
  const [range, setRange] = React.useState<Range>("90d")
  const [notify, setNotify] = React.useState(NOTIFY_DEFAULT)
  const [pending, setPending] = React.useState(false)

  const submit = async () => {
    setPending(true)
    try {
      await start({ guildId, trackerId: tracker._id, range, ...notifyArgs(notify) })
      setOpen(false)
    } catch (error) {
      toast.add({ title: "Couldn't start", description: errorMessage(error), type: "error" })
    } finally {
      setPending(false)
    }
  }

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <Tooltip>
        <TooltipTrigger
          render={
            <DialogTrigger
              render={
                <Button
                  variant="ghost"
                  size="icon"
                  aria-label={`Count past messages for ${tracker.name}`}
                  disabled={running || !tracker.enabled}
                />
              }
            />
          }
        >
          <Icon icon={TimeQuarterPassIcon} />
        </TooltipTrigger>
        <TooltipContent>Count past messages</TooltipContent>
      </Tooltip>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Count past messages for {trackerLabel(tracker)}</DialogTitle>
          <DialogDescription>
            Otto reads the server&apos;s message history and counts{" "}
            {tracker.kind === "phrase" ? `every "${tracker.phrase}"` : `${tracker.emojiDisplay} reactions`} it
            finds. Nothing is counted twice, so it&apos;s safe to run again.
          </DialogDescription>
        </DialogHeader>
        <Field>
          <FieldLabel>How far back</FieldLabel>
          <ToggleGroup
            variant="outline"
            value={[range]}
            onValueChange={(value) => value[0] && setRange(value[0] as Range)}
            className="flex-wrap"
          >
            {RANGES.map((r) => (
              <ToggleGroupItem key={r.value} value={r.value}>
                {r.label}
              </ToggleGroupItem>
            ))}
          </ToggleGroup>
          <FieldDescription>
            Every channel, thread, forum post and voice chat this tracker counts in, if Otto can read it. You can
            leave this page while it runs.
          </FieldDescription>
          {range === "all" && <AllTimeNotice />}
        </Field>
        <NotifyField value={notify} onChange={setNotify} />
        <DialogFooter>
          <Button onClick={submit} disabled={pending || !notifyReady(notify)}>
            {pending && <Spinner data-icon="inline-start" />}
            Start counting
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}

/** Shown when "All time" is picked: the whole history can be a lot of messages. */
function AllTimeNotice() {
  return (
    <Alert variant="info">
      <Icon icon={InformationCircleIcon} />
      <AlertTitle>All time can take a while</AlertTitle>
      <AlertDescription>
        Otto reads every message the server has ever sent, about 100 at a time. A few thousand messages take a
        minute or two; years of history can take an hour or more. Progress shows on the tracker, and you can
        cancel any time.
      </AlertDescription>
    </Alert>
  )
}
