"use client"

import Link from "next/link"
import { useMutation, useQuery } from "convex/react"
import { api } from "@repo/backend/convex/_generated/api"
import { KEPT_DAYS } from "@repo/backend/convex/lib/keptAnswers"

import type { LeaderboardVisibility } from "@/components/app/copy-leaderboard-link"
import { AI_DATA_NOTE } from "@/components/app/ai-features-prompt"
import { Detail, DetailList } from "@/components/app/detail-list"
import { DisclosureRow } from "@/components/app/disclosure-row"
import { useGuild } from "@/components/app/guild-context"
import { TEXT_LINK } from "@/components/app/links"
import { MenuPath } from "@/components/app/menu-path"
import { NoticesChannelRow } from "@/components/app/notices-channel"
import { OttoPersonality } from "@/components/app/otto-personality"
import { PageSection } from "@/components/app/page-section"
import { PageTabs } from "@/components/app/page-tabs"
import { RestoreDataNotice, ServerDangerZone } from "@/components/app/server-data"
import { SettingRow } from "@/components/app/setting-row"
import {
  Combobox,
  ComboboxContent,
  ComboboxEmpty,
  ComboboxInput,
  ComboboxItem,
  ComboboxList,
} from "@/components/ui/combobox"
import { SegmentedControl } from "@/components/ui/segmented-control"
import { Select, SelectContent, SelectGroup, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"
import { Skeleton } from "@/components/ui/skeleton"
import { Switch } from "@/components/ui/switch"
import { toast } from "@/components/ui/toast"
import { trackSettings } from "@/lib/analytics"
import { errorMessage } from "@/lib/errors"

const TIMEZONES = Intl.supportedValuesOf("timeZone")

const VISIBILITY_OPTIONS: { value: LeaderboardVisibility; label: string }[] = [
  { value: "public", label: "Public" },
  { value: "members", label: "Members only" },
  { value: "managers", label: "Admins only" },
]

const VISIBILITY_HELP: Record<LeaderboardVisibility, string> = {
  public: "Anyone with the link can see it.",
  members: "People in this server can see it, signed in with Discord.",
  managers: "Only server admins can see it, on this dashboard. Commands like /kudos still work, without the link.",
}

const VISIBILITY_SAVED: Record<LeaderboardVisibility, string> = {
  public: "Server Hub is public",
  members: "Server Hub is members only",
  managers: "Server Hub is admins only",
}

/** "Each person can make one every 5 minutes, and the server 10 a day." Empty for the owner, who has no limits. */
function summaryLimits({
  summaryCooldownSeconds: cooldown,
  summariesPerDay: perDay,
}: {
  summaryCooldownSeconds: number | null
  summariesPerDay: number | null
}) {
  const perPerson = cooldown ? `Each person can make one every ${waitLabel(cooldown)}` : null
  if (perDay == null) return perPerson && `${perPerson}.`
  return perPerson ? `${perPerson}, and the server ${perDay} a day.` : `The server can make ${perDay} a day.`
}

/** "minute", "5 minutes", "90 seconds": what comes after "every". */
function waitLabel(seconds: number) {
  const [count, unit] = seconds % 60 === 0 ? [seconds / 60, "minute"] : [seconds, "second"]
  return count === 1 ? unit : `${count} ${unit}s`
}

export default function SettingsPage() {
  const { guildId } = useGuild()
  const settings = useQuery(api.guilds.getSettings, { guildId })
  const limits = useQuery(api.guilds.listLimits, { guildId })
  const update = useMutation(api.guilds.updateSettings)

  const save = async (changes: Omit<Parameters<typeof update>[0], "guildId">, message: string) => {
    try {
      await update({ guildId, ...changes })
      trackSettings("server", changes)
      toast.add({ title: message, type: "success" })
      return true
    } catch (error) {
      toast.add({ title: "Couldn't save", description: errorMessage(error), type: "error" })
      return false
    }
  }

  if (!settings || !limits) return <Skeleton className="h-80 max-w-2xl" />

  const visibility = settings.leaderboardVisibility

  const general = (
    <>
      <PageSection id="leaderboards" title="Leaderboards">
        <SettingRow
          controlId="timezone"
          title="Timezone"
          help="Sets when leaderboards start over. Changing it recounts past reactions."
          control="picker"
        >
          <Combobox
            items={TIMEZONES}
            value={settings.timezone}
            onValueChange={(tz) => {
              if (tz && tz !== settings.timezone) void save({ timezone: tz as string }, `Timezone set to ${tz}`)
            }}
          >
            <ComboboxInput id="timezone" placeholder="Search timezones" className="w-full" />
            <ComboboxContent>
              <ComboboxEmpty>No timezone found.</ComboboxEmpty>
              <ComboboxList>
                {(tz: string) => (
                  <ComboboxItem key={tz} value={tz}>
                    {tz}
                  </ComboboxItem>
                )}
              </ComboboxList>
            </ComboboxContent>
          </Combobox>
        </SettingRow>
        <SettingRow title="Weeks start on">
          <SegmentedControl
            aria-label="Weeks start on"
            value={settings.weekStart}
            onValueChange={(day) => {
              if (day !== settings.weekStart) {
                void save({ weekStart: day }, `Weeks now start on ${day === "monday" ? "Monday" : "Sunday"}`)
              }
            }}
            options={[
              { value: "monday", label: "Monday" },
              { value: "sunday", label: "Sunday" },
            ]}
          />
        </SettingRow>
        <SettingRow
          id="server-hub"
          controlId="server-hub-visibility"
          title="Server Hub"
          help={
            <>
              {VISIBILITY_HELP[visibility]}{" "}
              {visibility !== "managers" && (
                <Link href={`/hub/${guildId}`} target="_blank" className={TEXT_LINK}>
                  Open it
                </Link>
              )}
            </>
          }
          control="picker"
        >
          <Select
            items={VISIBILITY_OPTIONS}
            value={visibility}
            onValueChange={(next) => {
              if (next && next !== visibility) void save({ leaderboardVisibility: next }, VISIBILITY_SAVED[next])
            }}
          >
            <SelectTrigger id="server-hub-visibility" aria-label="Who can see the Server Hub" className="w-full">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectGroup>
                {VISIBILITY_OPTIONS.map((option) => (
                  <SelectItem key={option.value} value={option.value}>
                    {option.label}
                  </SelectItem>
                ))}
              </SelectGroup>
            </SelectContent>
          </Select>
        </SettingRow>
      </PageSection>

      <PageSection id="messages" title="Messages">
        <SettingRow
          id="personal-actions"
          controlId="personal-actions-switch"
          title="Personal actions"
          help="Members can react 🔖 to save a private copy of a message."
        >
          <Switch
            id="personal-actions-switch"
            checked={settings.personalActions}
            onCheckedChange={(on) =>
              void save(
                { personalActions: on },
                on ? "Personal actions are on" : "Personal actions are off. Saved copies stay."
              )
            }
          />
        </SettingRow>
        <NoticesChannelRow />
      </PageSection>
    </>
  )

  const ai = (
    <>
      <PageSection id="ai" title="AI" titleHidden>
        <SettingRow
          controlId="ai-features"
          title="AI features"
          help={`The main switch for everything below. ${AI_DATA_NOTE}`}
        >
          <Switch
            id="ai-features"
            checked={settings.aiFeatures}
            onCheckedChange={(on) => void save({ aiFeatures: on }, on ? "AI features are on" : "AI features are off")}
          />
        </SettingRow>
      </PageSection>
      <PageSection id="ai-parts" title="Choose what's on">
        <SettingRow
          id="ai-answers"
          controlId="ai-answers-switch"
          disabled={!settings.aiFeatures}
          title="AI answers"
          help="Members can ask @Otto anything your saved replies don't cover."
        >
          <Switch
            id="ai-answers-switch"
            disabled={!settings.aiFeatures}
            checked={settings.aiAnswers}
            onCheckedChange={(on) => void save({ aiAnswers: on }, on ? "AI answers are on" : "AI answers are off")}
          />
        </SettingRow>
        <SettingRow
          controlId="ai-answers-replies"
          title="Learn from saved replies"
          help="AI answers can use them as facts about this server. They go to Anthropic too."
          disabled={!settings.aiAnswers}
        >
          <Switch
            id="ai-answers-replies"
            checked={settings.aiAnswersUseReplies}
            disabled={!settings.aiAnswers}
            onCheckedChange={(on) =>
              void save(
                { aiAnswersUseReplies: on },
                on ? "AI answers use your saved replies" : "AI answers don't use your saved replies"
              )
            }
          />
        </SettingRow>
        <SettingRow
          controlId="ai-summaries"
          disabled={!settings.aiFeatures}
          title="AI summaries"
          help={
            <>
              Members can catch up on a channel with /summarize. Choose who can use it in Discord, under{" "}
              <MenuPath steps={["Server Settings", "Integrations", "Otto"]} />.
            </>
          }
        >
          <Switch
            id="ai-summaries"
            disabled={!settings.aiFeatures}
            checked={settings.summaries}
            onCheckedChange={(on) => void save({ summaries: on }, on ? "AI summaries are on" : "AI summaries are off")}
          />
        </SettingRow>
        <SettingRow
          id="rating-buttons"
          controlId="rating-buttons-switch"
          disabled={!settings.aiFeatures}
          title="Rating buttons"
          help={`Members can mark AI replies Useful or Not useful. Otto keeps Not useful questions and answers for up to ${KEPT_DAYS} days.`}
        >
          <Switch
            id="rating-buttons-switch"
            disabled={!settings.aiFeatures}
            checked={settings.ratingReactions}
            onCheckedChange={(on) =>
              void save({ ratingReactions: on }, on ? "Rating buttons are on" : "Rating buttons are off")
            }
          />
        </SettingRow>
        <SettingRow
          controlId="feedback-write-ups"
          disabled={!settings.aiFeatures}
          title="Feedback write-ups"
          help="AI turns feedback into a clear write-up for the people who make Otto."
        >
          <Switch
            id="feedback-write-ups"
            disabled={!settings.aiFeatures}
            checked={settings.feedbackWriteUps}
            onCheckedChange={(on) =>
              void save({ feedbackWriteUps: on }, on ? "Feedback write-ups are on" : "Feedback write-ups are off")
            }
          />
        </SettingRow>
      </PageSection>
      <OttoPersonality
        preset={settings.personality}
        darkHumor={settings.darkHumor}
        notes={settings.personalityNotes}
        disabled={!settings.aiAnswers}
        save={save}
      />
      <DisclosureRow label="What Otto sends and keeps">
        <DetailList>
          <Detail label="AI answers">
            Sends the question, the channel&apos;s last 10 messages, the message it replies to, and up to two images
            or GIFs from the question or that message. Up to {settings.aiPerDay.toLocaleString()} answers a day for the whole
            server.
          </Detail>
          <Detail label="Personality">
            Sends your description of how Otto should sound each time AI writes a joke or an answer. Drafting one from
            chat sends up to 500 recent messages without usernames, and Otto doesn&apos;t keep them.
          </Detail>
          <Detail label="AI summaries">
            Sends up to 500 messages, and Otto doesn&apos;t keep any of it. {summaryLimits(limits)}
          </Detail>
          <Detail label="Rating buttons">
            When someone rates an answer Not useful, Otto keeps it and the question for up to {KEPT_DAYS} days, without
            the asker&apos;s name or any mentions. Otto&apos;s staff review them with help from Anthropic&apos;s Claude.
            They see vote totals, never who voted. With rating buttons off, nothing is kept.
          </Detail>
          <Detail label="Feedback write-ups">
            Sends the feedback. When it&apos;s a Discord message, the 4 messages people wrote before it go too.
          </Detail>
        </DetailList>
        <p className="text-sm text-muted-foreground">
          Everything sent goes to Anthropic. The full terms are in the{" "}
          <Link href="/privacy#ai" className={TEXT_LINK}>
            Privacy Policy
          </Link>
          .
        </p>
      </DisclosureRow>
    </>
  )

  return (
    <div className="flex max-w-2xl flex-col gap-10">
      <RestoreDataNotice />
      <PageTabs
        aria-label="Settings"
        tabs={[
          { value: "general", label: "General", content: general },
          { value: "ai", label: "AI", content: ai },
          { value: "danger", label: "Danger zone", content: <ServerDangerZone guildName={settings.name} /> },
        ]}
      />
    </div>
  )
}
