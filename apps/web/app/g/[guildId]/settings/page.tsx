"use client"

import * as React from "react"
import Link from "next/link"
import { useMutation, useQuery } from "convex/react"
import { api } from "@repo/backend/convex/_generated/api"
import { VOTER_DAYS } from "@repo/backend/convex/lib/ratings"
import { Icon } from "@/components/ui/icon"
import { TEXT_LINK } from "@/components/app/links"
import { MenuPath } from "@/components/app/menu-path"
import { LinkSquare02Icon } from "@hugeicons/core-free-icons"

import { CopyLeaderboardLink, type LeaderboardVisibility } from "@/components/app/copy-leaderboard-link"
import { useGuild } from "@/components/app/guild-context"
import { MenuPath } from "@/components/app/menu-path"
import { DangerZone, RestoreDataNotice } from "@/components/app/server-data"
import { Button } from "@/components/ui/button"
import { Card, CardAction, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card"
import {
  Combobox,
  ComboboxContent,
  ComboboxEmpty,
  ComboboxInput,
  ComboboxItem,
  ComboboxList,
} from "@/components/ui/combobox"
import { Field, FieldGroup, FieldLabel } from "@/components/ui/field"
import { Skeleton } from "@/components/ui/skeleton"
import { Switch } from "@/components/ui/switch"
import { ChoiceCards } from "@/components/ui/choice-cards"
import { toast } from "@/components/ui/toast"
import { SegmentedControl } from "@/components/ui/segmented-control"
import { errorMessage } from "@/lib/errors"

const TIMEZONES = Intl.supportedValuesOf("timeZone")

const VISIBILITY_OPTIONS: { value: LeaderboardVisibility; label: string; description: string }[] = [
  { value: "public", label: "Public", description: "Anyone with the link, no sign-in needed." },
  {
    value: "members",
    label: "Members only",
    description: "People in this server, after signing in with Discord.",
  },
  {
    value: "managers",
    label: "Managers only",
    description: "Bot managers on this dashboard. No link in /kudos and friends.",
  },
]

const VISIBILITY_SAVED: Record<LeaderboardVisibility, string> = {
  public: "Leaderboard is public",
  members: "Leaderboard is members only",
  managers: "Leaderboard is managers only",
}

/**
 * "Each summary reads up to 500 messages, each person can make one every 30
 * seconds, and the server can make 50 a day." with the limits in force. The
 * owner has none, so they only see the first part.
 */
function summaryLimits({
  summaryCooldownSeconds: cooldown,
  summariesPerDay: perDay,
}: {
  summaryCooldownSeconds: number | null
  summariesPerDay: number | null
}) {
  const parts = ["each summary reads up to 500 messages"]
  if (cooldown) parts.push(`each person can make one every ${cooldown} ${cooldown === 1 ? "second" : "seconds"}`)
  if (perDay != null) parts.push(`the server can make ${perDay} a day`)
  const text = parts.length > 1 ? `${parts.slice(0, -1).join(", ")}, and ${parts.at(-1)}` : parts[0]
  return `${text.charAt(0).toUpperCase()}${text.slice(1)}.`
}

export default function SettingsPage() {
  const { guildId } = useGuild()
  const settings = useQuery(api.guilds.getSettings, { guildId })
  const limits = useQuery(api.guilds.listLimits, { guildId })
  const update = useMutation(api.guilds.updateSettings)

  const save = async (changes: Omit<Parameters<typeof update>[0], "guildId">, message: string) => {
    try {
      await update({ guildId, ...changes })
      toast.add({ title: message, type: "success" })
    } catch (error) {
      toast.add({ title: "Couldn't save", description: errorMessage(error), type: "error" })
    }
  }

  if (!settings || !limits) return <Skeleton className="h-80 max-w-2xl" />

  return (
    <div className="flex max-w-2xl flex-col gap-10">
      <RestoreDataNotice />
      <Card variant="plain">
        <CardHeader>
          <CardTitle>Leaderboard periods</CardTitle>
          <CardDescription>
            Daily, weekly, monthly and yearly leaderboards follow these. Changing them recounts existing reactions in
            the background.
          </CardDescription>
        </CardHeader>
        <CardContent>
          <FieldGroup>
            <Field>
              <FieldLabel htmlFor="timezone">Timezone</FieldLabel>
              <Combobox
                items={TIMEZONES}
                value={settings.timezone}
                onValueChange={(tz) => {
                  if (tz && tz !== settings.timezone) {
                    void save({ timezone: tz as string }, `Timezone set to ${tz}`)
                  }
                }}
              >
                <ComboboxInput id="timezone" placeholder="Search timezones" />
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
            </Field>
            <Field>
              <FieldLabel>Weeks start on</FieldLabel>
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
            </Field>
          </FieldGroup>
        </CardContent>
      </Card>

      <Card variant="plain">
        <CardHeader>
          <CardTitle>Who can see the Server Hub</CardTitle>
          <CardDescription>
            The Server Hub is this server&apos;s page on the web, with its leaderboards and most-used reactions. This
            also covers the links Otto adds to /kudos and friends. Slash commands in Discord always work.
          </CardDescription>
        </CardHeader>
        <CardContent>
          <FieldGroup>
            <ChoiceCards
              aria-label="Who can see the Server Hub"
              value={settings.leaderboardVisibility}
              onValueChange={(visibility) => {
                if (visibility !== settings.leaderboardVisibility) {
                  void save({ leaderboardVisibility: visibility }, VISIBILITY_SAVED[visibility])
                }
              }}
              options={VISIBILITY_OPTIONS}
            />
            {settings.leaderboardVisibility !== "managers" && (
              <div className="flex flex-wrap gap-2">
                <Button variant="outline" render={<Link href={`/hub/${guildId}`} target="_blank" />}>
                  Open Server Hub
                  <Icon icon={LinkSquare02Icon} data-icon="inline-end" />
                </Button>
                <CopyLeaderboardLink
                  guildId={guildId}
                  guildName={settings.name}
                  visibility={settings.leaderboardVisibility}
                  canManage
                  label="Copy link"
                />
              </div>
            )}
          </FieldGroup>
        </CardContent>
      </Card>

      <Card variant="plain">
        <CardHeader>
          <CardTitle>AI summaries</CardTitle>
          <CardDescription>
            Let members catch up on a channel with a short AI summary of what they missed.
          </CardDescription>
          <CardAction>
            <Switch
              aria-label="AI summaries"
              checked={settings.summaries}
              onCheckedChange={(on) =>
                void save({ summaries: on }, on ? "AI summaries are on" : "AI summaries are off")
              }
            />
          </CardAction>
        </CardHeader>
        <CardContent className="flex flex-col gap-3 text-sm text-muted-foreground">
          <p>
            Members can run <code className="text-foreground">/summarize</code>, pick{" "}
            <MenuPath steps={["Apps", "Summarize from here"]} /> on a message, or mention{" "}
            <span className="text-foreground">@Otto summarize</span>. Summaries are posted in the channel;{" "}
            <code className="text-foreground">/summarize private:True</code> keeps one to yourself.
          </p>
          <p>
            To post a summary of a channel every day or week, set one up on the{" "}
            <Link href={`/g/${guildId}/summaries`} className={TEXT_LINK}>
              Summaries
            </Link>{" "}
            page or with <code className="text-foreground">/auto-summary</code>.
          </p>
          <p>
            The messages being summarized are sent to Anthropic&apos;s Claude to write the summary. Otto doesn&apos;t
            store the messages or the summaries. {summaryLimits(limits)}
          </p>
          <p>
            To limit who can use <code className="text-foreground">/summarize</code>, use Discord&apos;s{" "}
            <MenuPath steps={["Server Settings", "Integrations", "Otto"]} />.
          </p>
        </CardContent>
      </Card>

      <Card variant="plain">
        <CardHeader>
          <CardTitle>Personal actions</CardTitle>
          <CardDescription>Let members react 🔖 to a message to save it to their own saved board.</CardDescription>
          <CardAction>
            <Switch
              aria-label="Personal actions"
              checked={settings.personalActions}
              onCheckedChange={(on) =>
                void save({ personalActions: on }, on ? "Personal actions are on" : "Personal actions are off")
              }
            />
          </CardAction>
        </CardHeader>
        <CardContent className="flex flex-col gap-3 text-sm text-muted-foreground">
          <p>
            Otto copies the message&apos;s text, author and a link to it onto the member&apos;s saved board on this
            dashboard. Only that member sees it, and Otto doesn&apos;t react or post anything. Taking the 🔖 off
            un-saves it.
          </p>
          <p>Turning this off stops new saves. Messages members already saved stay on their boards.</p>
        </CardContent>
      </Card>

      <Card variant="plain">
        <CardHeader>
          <CardTitle>Rating reactions</CardTitle>
          <CardDescription className="text-pretty">
            Otto adds 👍 and 👎 to its AI summaries and answers, so members can say whether they helped.
          </CardDescription>
          <CardAction>
            <Switch
              aria-label="Rating reactions"
              checked={settings.ratingReactions}
              onCheckedChange={(on) =>
                void save({ ratingReactions: on }, on ? "Rating reactions are on" : "Rating reactions are off")
              }
            />
          </CardAction>
        </CardHeader>
        <CardContent className="flex flex-col gap-3 text-sm text-muted-foreground">
          <p>
            Votes help Otto&apos;s developer make the AI replies better. They only see how many people voted each way,
            never who. Otto forgets who voted after {VOTER_DAYS} days and keeps only the counts.
          </p>
          <p>Each member has one vote per reply: their latest.</p>
          <p>Turning this off removes Otto&apos;s 👍 and 👎 from recent replies.</p>
        </CardContent>
      </Card>

      <Card variant="plain">
        <CardHeader>
          <CardTitle>Feedback write-ups</CardTitle>
          <CardDescription className="text-pretty">
            Have AI turn feedback from this server into a clear write-up for the people who make Otto.
          </CardDescription>
          <CardAction>
            <Switch
              aria-label="Feedback write-ups"
              checked={settings.feedbackWriteUps}
              onCheckedChange={(on) =>
                void save({ feedbackWriteUps: on }, on ? "Feedback write-ups are on" : "Feedback write-ups are off")
              }
            />
          </CardAction>
        </CardHeader>
        <CardContent className="flex flex-col gap-3 text-sm text-muted-foreground">
          <p>
            When someone sends feedback with <code className="text-foreground">/feedback</code> or{" "}
            <MenuPath steps={["Apps", "Send as feedback to Otto"]} />, it&apos;s sent to
            Anthropic&apos;s Claude to write a short summary. With a message sent as feedback, the 4 messages people
            wrote before it go too, so Claude can tell what it&apos;s about. Messages by bots are left out.
          </p>
          <p>
            Their own words always go along with the write-up. Otto doesn&apos;t keep any of it once it&apos;s filed.
            Otto&apos;s staff also cap how many write-ups run each day.
          </p>
        </CardContent>
      </Card>

      <DangerZone guildName={settings.name} />
    </div>
  )
}
