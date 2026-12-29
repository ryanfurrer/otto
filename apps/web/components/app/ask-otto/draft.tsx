"use client"

import * as React from "react"
import { useAction, useMutation } from "convex/react"
import type { FunctionReturnType } from "convex/server"
import { api } from "@repo/backend/convex/_generated/api"
import type { Id } from "@repo/backend/convex/_generated/dataModel"
import { MAX_EMOJIS } from "@repo/backend/convex/lib/trackerLists"
import { PLATFORM_NAMES } from "@repo/backend/convex/lib/streamTemplates"

import { useDraftEdits } from "@/components/app/ask-otto/draft-edits"
import { EmojiField, EmojiListField } from "@/components/app/emoji"
import { useGuild } from "@/components/app/guild-context"
import { trackerLabel } from "@/components/app/leaderboard-view"
import { useLiveAlertDefault } from "@/components/app/live-alert-default"
import { LiveAlertFields, type LiveAlertForm } from "@/components/app/streams/alert-fields"
import { ScheduleFields, validMinMessages, type ScheduleForm } from "@/components/app/summaries/schedule-fields"
import {
  ChannelFilterField,
  PhraseListField,
  TrackerAccessField,
  type ChannelMode,
  type TrackerAccess,
} from "@/components/app/trackers/fields"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Card, CardAction, CardContent, CardDescription, CardFooter, CardHeader, CardTitle } from "@/components/ui/card"
import { Field, FieldGroup, FieldLabel, FieldLegend, FieldSet } from "@/components/ui/field"
import { Input } from "@/components/ui/input"
import { Spinner } from "@/components/ui/spinner"
import { toast } from "@/components/ui/toast"
import { errorMessage } from "@/lib/errors"
import { nameMentions } from "@/lib/mentions"
import { cn } from "@/lib/utils"

type Conversation = NonNullable<FunctionReturnType<typeof api.agent.get>>
export type AgentDraft = NonNullable<Conversation["draft"]>

type TrackerForm = {
  kind: "tracker"
  /** Otto only drafts reaction and phrase trackers, but the stored draft takes any kind. */
  trackerKind: Extract<AgentDraft, { kind: "tracker" }>["trackerKind"]
  name: string
  /** Phrase trackers: the emoji shown with the name. */
  emoji: string
  /** Reaction trackers: the emojis that count. */
  emojis: string[]
  phrases: string[]
  channelMode: ChannelMode
  channelIds: string[]
  access: TrackerAccess
  roleIds: string[]
}

export type DraftForm = TrackerForm | ({ kind: "alert" } & LiveAlertForm) | ({ kind: "summary" } & ScheduleForm)

/** What was saved, for the link that follows. */
export type Saved = { href: string; linkText: string }

const KIND_NAMES = { tracker: "tracker", alert: "live alert", summary: "summary" } as const

function formFromDraft(draft: AgentDraft): DraftForm {
  switch (draft.kind) {
    case "tracker":
      return {
        kind: "tracker",
        trackerKind: draft.trackerKind,
        name: draft.name,
        emoji: draft.emojis[0] ?? "",
        emojis: draft.emojis,
        phrases: draft.phrases.length ? draft.phrases : [""],
        channelMode: draft.channelMode,
        channelIds: draft.channelIds,
        access: draft.access,
        roleIds: draft.roleIds,
      }
    case "alert":
      return { kind: "alert", url: draft.url, channelId: draft.channelId, pingRoleIds: draft.pingRoleIds }
    case "summary":
      return {
        kind: "summary",
        channelId: draft.channelId,
        postChannelIds: draft.postChannelIds,
        frequency: draft.frequency,
        hour: draft.hour,
        weekday: draft.weekday ?? 1,
        minMessages: String(draft.minMessages),
      }
  }
}

/**
 * The draft's form with the person's edits. Call it in the page, above the
 * wide and narrow layouts, so edits survive the window crossing `lg`.
 */
export function useDraftForm(draft: AgentDraft | undefined) {
  return useDraftEdits(draft, formFromDraft)
}

function ready(form: DraftForm) {
  switch (form.kind) {
    case "tracker":
      return (
        !!form.name.trim() &&
        (form.trackerKind === "phrase"
          ? !!form.emoji.trim() && form.phrases.some((p) => p.trim().length >= 2)
          : form.emojis.length > 0)
      )
    case "alert":
      return !!form.url.trim() && !!form.channelId
    case "summary":
      return !!form.channelId && validMinMessages(form)
  }
}

/** "ninja" from https://twitch.tv/ninja, "@name" from a YouTube link. */
function streamerFrom(url: string) {
  return url.split(/[/?#]/).filter(Boolean).pop() ?? url
}

/**
 * The thing Otto proposes, as that feature's normal form filled in. The person
 * can change any field, then saves it with the feature's usual create
 * function, so every check it makes still applies. The form's state lives in
 * the page (`useDraftForm`), so it survives the layout switching.
 */
export function DraftCard({
  conversationId,
  form,
  onFormChange: setForm,
  busy,
  onSaved,
  onChangeSomething,
}: {
  conversationId: Id<"agentConversations">
  form: DraftForm
  onFormChange: (form: DraftForm) => void
  /** Otto is working on a new version: keep this one in view, but don't save it. */
  busy: boolean
  onSaved: (saved: Saved) => void
  onChangeSomething: () => void
}) {
  const { guildId, channelName, roleName } = useGuild()
  const liveAlertDefault = useLiveAlertDefault()
  const createTracker = useMutation(api.trackers.create)
  const addStream = useAction(api.streams.add)
  const saveSchedule = useAction(api.autoSummaries.save)
  const markSaved = useMutation(api.agent.markSaved)
  const [pending, setPending] = React.useState(false)
  const kindName = KIND_NAMES[form.kind]

  const save = async (event: React.FormEvent) => {
    event.preventDefault()
    if (!ready(form) || busy) return
    setPending(true)
    try {
      let saved: Saved
      if (form.kind === "tracker") {
        const isPhrase = form.trackerKind === "phrase"
        const created = await createTracker({
          guildId,
          kind: form.trackerKind,
          name: form.name,
          ...(isPhrase
            ? { emoji: form.emoji, phrases: form.phrases.map((p) => p.trim()).filter(Boolean) }
            : form.trackerKind === "reaction"
              ? { emojis: form.emojis, access: form.access, roleIds: form.access === "roles" ? form.roleIds : [] }
              : { emojis: form.emojis }),
          channelMode: form.channelMode,
          channelIds: form.channelMode === "all" ? [] : form.channelIds,
        })
        const label = trackerLabel(created)
        saved = { href: `/g/${guildId}/trackers/${encodeURIComponent(created.key)}`, linkText: `Open ${label}` }
        toast.add({ title: "Tracker added", description: label, type: "success" })
      } else if (form.kind === "alert") {
        const result = await addStream({
          guildId,
          url: form.url,
          channelId: form.channelId!,
          pingRoleIds: form.pingRoleIds,
        })
        saved = { href: `/g/${guildId}/streams`, linkText: "See it on Live alerts" }
        if (result.alreadyFollowing) {
          toast.add({
            title: `Updated ${result.displayName}`,
            description: "This server already had an alert for it. Its channel, pings and message were replaced.",
            type: "success",
          })
        } else {
          toast.add({
            title: "Live alert added",
            description: `${result.displayName} on ${PLATFORM_NAMES[result.platform]}`,
            type: "success",
          })
        }
      } else {
        await saveSchedule({
          guildId,
          channelId: form.channelId!,
          postChannelIds: form.postChannelIds,
          frequency: form.frequency,
          hour: form.hour,
          weekday: form.frequency === "weekly" ? form.weekday : undefined,
          minMessages: Number(form.minMessages),
        })
        saved = { href: `/g/${guildId}/summaries`, linkText: "See it on Summaries" }
        toast.add({ title: "Summary added", type: "success" })
      }
      // Saved for real; marking the conversation done can fail without losing anything.
      await markSaved({ guildId, conversationId }).catch(() => {})
      onSaved(saved)
    } catch (error) {
      toast.add({
        title: "Couldn't save",
        description: nameMentions(errorMessage(error), { channelName, roleName }),
        type: "error",
      })
    } finally {
      setPending(false)
    }
  }

  const title =
    form.kind === "tracker"
      ? trackerLabel({
          name: form.name.trim() || "New tracker",
          emojiDisplay: (form.trackerKind === "phrase" ? form.emoji : form.emojis[0]) ?? "",
        }).trim()
      : form.kind === "alert"
        ? form.url.trim()
          ? `Live alert for ${streamerFrom(form.url.trim())}`
          : "Live alert"
        : `${form.frequency === "weekly" ? "Weekly" : "Daily"} summary${form.channelId ? ` of ${channelName(form.channelId)}` : ""}`

  return (
    // shrink-0: in the wide layout's scrolling column, the card's overflow-hidden would
    // otherwise let it shrink to fit and cut off its footer.
    <Card className={cn("shrink-0 transition-opacity", busy && "opacity-60")} aria-busy={busy}>
      <form onSubmit={save} className="flex flex-col gap-(--card-spacing)">
        <CardHeader>
          <CardTitle>{title}</CardTitle>
          <CardDescription>
            {form.kind === "tracker"
              ? form.trackerKind === "phrase"
                ? "Counts messages that say a phrase."
                : form.trackerKind === "emojiUse"
                  ? "Counts messages that use its emoji."
                  : "Counts emoji reactions."
              : form.kind === "alert"
                ? "Posts when the channel goes live."
                : "Posts an AI summary of the channel."}
          </CardDescription>
          <CardAction>
            <Badge variant="outline">Draft {kindName}</Badge>
          </CardAction>
        </CardHeader>
        <CardContent>
          {form.kind === "tracker" && <TrackerDraftFields form={form} onChange={setForm} />}
          {form.kind === "alert" && (
            <FieldGroup>
              <LiveAlertFields
                defaultChannelId={liveAlertDefault.status === "ok" ? liveAlertDefault.channelId : null}
                value={form}
                onChange={(next) => setForm({ ...form, ...next })}
              />
            </FieldGroup>
          )}
          {form.kind === "summary" && (
            <ScheduleFields value={form} onChange={(next) => setForm({ ...form, ...next })} />
          )}
        </CardContent>
        <CardFooter className="flex-wrap gap-2">
          <Button type="submit" disabled={pending || busy || !ready(form)}>
            {pending && <Spinner data-icon="inline-start" />}
            Save {kindName}
          </Button>
          <Button type="button" variant="outline" disabled={busy} onClick={onChangeSomething}>
            Change something
          </Button>
        </CardFooter>
      </form>
    </Card>
  )
}

/** The same fields as a tracker's page: basics, channels, and for reaction trackers, who can react. */
function TrackerDraftFields({ form, onChange }: { form: TrackerForm; onChange: (form: TrackerForm) => void }) {
  const isPhrase = form.trackerKind === "phrase"
  return (
    <FieldGroup>
      <div className={cn("grid gap-4", isPhrase && "sm:grid-cols-[1fr_10rem]")}>
        <Field>
          <FieldLabel htmlFor="draft-tracker-name">Name</FieldLabel>
          <Input
            id="draft-tracker-name"
            required
            maxLength={32}
            value={form.name}
            onChange={(e) => onChange({ ...form, name: e.target.value })}
          />
        </Field>
        {isPhrase && (
          <Field>
            <FieldLabel htmlFor="draft-tracker-emoji">Emoji</FieldLabel>
            <EmojiField
              id="draft-tracker-emoji"
              value={form.emoji}
              onChange={(emoji) => onChange({ ...form, emoji })}
            />
          </Field>
        )}
      </div>
      {isPhrase ? (
        <PhraseListField phrases={form.phrases} onChange={(phrases) => onChange({ ...form, phrases })} />
      ) : (
        <Field>
          <FieldLabel htmlFor="draft-tracker-emojis">Emoji</FieldLabel>
          <EmojiListField
            id="draft-tracker-emojis"
            value={form.emojis}
            max={MAX_EMOJIS}
            onChange={(emojis) => onChange({ ...form, emojis })}
          />
        </Field>
      )}
      <FieldSet>
        <FieldLegend variant="label">Channels</FieldLegend>
        <ChannelFilterField
          mode={form.channelMode}
          ids={form.channelIds}
          onChange={(channelMode, channelIds) => onChange({ ...form, channelMode, channelIds })}
        />
      </FieldSet>
      {form.trackerKind === "reaction" && (
        <FieldSet>
          <FieldLegend variant="label">Who can react</FieldLegend>
          <TrackerAccessField
            access={form.access}
            roleIds={form.roleIds}
            onChange={(access, roleIds) => onChange({ ...form, access, roleIds })}
          />
        </FieldSet>
      )}
      <p className="text-sm text-pretty text-muted-foreground">
        Its name is also its slash command. Once it&apos;s saved, you can set up more on its page, like announcements.
      </p>
    </FieldGroup>
  )
}
