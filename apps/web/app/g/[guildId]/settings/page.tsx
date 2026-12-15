"use client"

import * as React from "react"
import Link from "next/link"
import { useMutation, useQuery } from "convex/react"
import { api } from "@repo/backend/convex/_generated/api"
import { Icon } from "@/components/ui/icon"
import { LinkSquare02Icon } from "@hugeicons/core-free-icons"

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
} from "@/components/ui/field"
import { Skeleton } from "@/components/ui/skeleton"
import { Switch } from "@/components/ui/switch"
import { toast } from "@/components/ui/toast"
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group"
import { errorMessage } from "@/lib/errors"

const TIMEZONES = Intl.supportedValuesOf("timeZone")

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
          <CardTitle>Public leaderboard</CardTitle>
          <CardDescription>A read-only page anyone with the link can open.</CardDescription>
        </CardHeader>
        <CardContent>
          <FieldGroup>
            <Field orientation="horizontal">
              <FieldContent>
                <FieldLabel htmlFor="public-leaderboard">Show leaderboard publicly</FieldLabel>
                <FieldDescription>Turn off to limit leaderboards to Discord and bot managers.</FieldDescription>
              </FieldContent>
              <Switch
                id="public-leaderboard"
                checked={settings.publicLeaderboard}
                onCheckedChange={(checked) =>
                  void save({ publicLeaderboard: checked }, checked ? "Leaderboard is public" : "Leaderboard is private")
                }
              />
            </Field>
            {settings.publicLeaderboard && (
              <Button
                variant="outline"
                className="self-start"
                render={<Link href={`/leaderboard/${guildId}`} target="_blank" />}
              >
                Open public page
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
