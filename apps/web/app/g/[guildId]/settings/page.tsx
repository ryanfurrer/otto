"use client"

import * as React from "react"
import Link from "next/link"
import { useMutation, useQuery } from "convex/react"
import { api } from "@repo/backend/convex/_generated/api"
import { Icon } from "@/components/ui/icon"
import { LinkSquare02Icon } from "@hugeicons/core-free-icons"

import { CopyLeaderboardLink, type LeaderboardVisibility } from "@/components/app/copy-leaderboard-link"
import { useGuild } from "@/components/app/guild-context"
import { DangerZone, RestoreDataNotice } from "@/components/app/server-data"
import { Button } from "@/components/ui/button"
import {
  Card,
  CardAction,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card"
import {
  Combobox,
  ComboboxContent,
  ComboboxEmpty,
  ComboboxInput,
  ComboboxItem,
  ComboboxList,
} from "@/components/ui/combobox"
import {
  Field,
  FieldContent,
  FieldDescription,
  FieldGroup,
  FieldLabel,
  FieldTitle,
} from "@/components/ui/field"
import { Skeleton } from "@/components/ui/skeleton"
import { Switch } from "@/components/ui/switch"
import { RadioGroup, RadioGroupItem } from "@/components/ui/radio-group"
import { toast } from "@/components/ui/toast"
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group"
import { errorMessage } from "@/lib/errors"

const TIMEZONES = Intl.supportedValuesOf("timeZone")

const VISIBILITY_OPTIONS: { value: LeaderboardVisibility; title: string; description: string }[] = [
  { value: "public", title: "Public", description: "Anyone with the link, no sign-in needed." },
  {
    value: "members",
    title: "Members only",
    description: "People in this server, after signing in with Discord.",
  },
  {
    value: "managers",
    title: "Managers only",
    description: "Bot managers on this dashboard. No link in /kudos and friends.",
  },
]

const VISIBILITY_SAVED: Record<LeaderboardVisibility, string> = {
  public: "Leaderboard is public",
  members: "Leaderboard is members only",
  managers: "Leaderboard is managers only",
}

export default function SettingsPage() {
  const { guildId } = useGuild()
  const settings = useQuery(api.guilds.getSettings, { guildId })
  const update = useMutation(api.guilds.updateSettings)

  const save = async (changes: Omit<Parameters<typeof update>[0], "guildId">, message: string) => {
    try {
      await update({ guildId, ...changes })
      toast.add({ title: message, type: "success" })
    } catch (error) {
      toast.add({ title: "Couldn't save", description: errorMessage(error), type: "error" })
    }
  }

  if (!settings) return <Skeleton className="h-80 max-w-2xl" />

  return (
    <div className="flex max-w-2xl flex-col gap-6">
      <RestoreDataNotice />
      <Card>
        <CardHeader>
          <CardTitle>Leaderboard periods</CardTitle>
          <CardDescription>
            Daily, weekly, monthly and yearly leaderboards follow these. Changing them recounts
            existing reactions in the background.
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
              <ToggleGroup
                variant="outline"
                value={[settings.weekStart]}
                onValueChange={(value) => {
                  const day = value[0] as "monday" | "sunday" | undefined
                  if (day && day !== settings.weekStart) {
                    void save({ weekStart: day }, `Weeks now start on ${day === "monday" ? "Monday" : "Sunday"}`)
                  }
                }}
              >
                <ToggleGroupItem value="monday">Monday</ToggleGroupItem>
                <ToggleGroupItem value="sunday">Sunday</ToggleGroupItem>
              </ToggleGroup>
            </Field>
          </FieldGroup>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>Who can see the Server Hub</CardTitle>
          <CardDescription>
            The Server Hub is this server&apos;s page on the web, with its leaderboards and most-used
            reactions. This also covers the links Otto adds to /kudos and friends. Slash commands in
            Discord always work.
          </CardDescription>
        </CardHeader>
        <CardContent>
          <FieldGroup>
            <RadioGroup
              value={settings.leaderboardVisibility}
              onValueChange={(value) => {
                const visibility = value as LeaderboardVisibility
                if (visibility !== settings.leaderboardVisibility) {
                  void save({ leaderboardVisibility: visibility }, VISIBILITY_SAVED[visibility])
                }
              }}
            >
              {VISIBILITY_OPTIONS.map((option) => (
                <FieldLabel key={option.value} htmlFor={`visibility-${option.value}`}>
                  <Field orientation="horizontal">
                    <FieldContent>
                      <FieldTitle>{option.title}</FieldTitle>
                      <FieldDescription>{option.description}</FieldDescription>
                    </FieldContent>
                    <RadioGroupItem value={option.value} id={`visibility-${option.value}`} />
                  </Field>
                </FieldLabel>
              ))}
            </RadioGroup>
            {settings.leaderboardVisibility !== "managers" && (
              <div className="flex flex-wrap gap-2">
                <Button
                  variant="outline"
                  render={<Link href={`/hub/${guildId}`} target="_blank" />}
                >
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

      <Card>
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
            <span className="text-foreground">Apps → Summarize from here</span> on a message, or
            mention <span className="text-foreground">@Otto summarize</span>. Summaries are posted in
            the channel; <code className="text-foreground">/summarize private:True</code> keeps one
            to yourself.
          </p>
          <p>
            To post a summary of a channel every day or week, set one up on the{" "}
            <Link href={`/g/${guildId}/summaries`} className="text-foreground underline underline-offset-4">
              Summaries
            </Link>{" "}
            page or with <code className="text-foreground">/auto-summary</code>.
          </p>
          <p>
            The messages being summarized are sent to Anthropic&apos;s Claude to write the summary.
            Otto doesn&apos;t store the messages or the summaries. Each summary reads up to 500
            messages, each person can make one every 30 seconds, and the server can make 50 a day.
          </p>
          <p>
            To limit who can use <code className="text-foreground">/summarize</code>, use Discord&apos;s
            Server Settings → Integrations → Otto.
          </p>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>Personal actions</CardTitle>
          <CardDescription>
            Let members react 🔖 to a message to save it to their own saved board.
          </CardDescription>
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
            Otto copies the message&apos;s text, author and a link to it onto the member&apos;s saved
            board on this dashboard. Only that member sees it, and Otto doesn&apos;t react or post
            anything. Taking the 🔖 off un-saves it.
          </p>
          <p>Turning this off stops new saves. Messages members already saved stay on their boards.</p>
        </CardContent>
      </Card>

      <DangerZone guildName={settings.name} />
    </div>
  )
}
