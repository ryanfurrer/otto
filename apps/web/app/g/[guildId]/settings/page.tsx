"use client"

import * as React from "react"
import Link from "next/link"
import { useMutation, useQuery } from "convex/react"
import { api } from "@repo/backend/convex/_generated/api"
import { Icon } from "@/components/ui/icon"
import { LinkSquare02Icon } from "@hugeicons/core-free-icons"

import type { LeaderboardVisibility } from "@/components/app/copy-leaderboard-link"
import { useGuild } from "@/components/app/guild-context"
import { DangerZone, RestoreDataNotice } from "@/components/app/server-data"
import { Button } from "@/components/ui/button"
import {
  Card,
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
          <CardTitle>Who can see the leaderboard</CardTitle>
          <CardDescription>
            For the web page at /leaderboard and the links Otto adds to /kudos and friends. Slash
            commands in Discord always work.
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
              <Button
                variant="outline"
                className="self-start"
                render={<Link href={`/leaderboard/${guildId}`} target="_blank" />}
              >
                Open leaderboard page
                <Icon icon={LinkSquare02Icon} data-icon="inline-end" />
              </Button>
            )}
          </FieldGroup>
        </CardContent>
      </Card>

      <DangerZone guildName={settings.name} />
    </div>
  )
}
