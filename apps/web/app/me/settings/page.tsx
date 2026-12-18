"use client"

import * as React from "react"
import { useMutation, useQuery } from "convex/react"
import { useTheme } from "next-themes"
import { InformationCircleIcon } from "@hugeicons/core-free-icons"
import { api } from "@repo/backend/convex/_generated/api"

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
import { Field, FieldContent, FieldDescription, FieldGroup, FieldLabel } from "@/components/ui/field"
import { Icon } from "@/components/ui/icon"
import { SegmentedControl } from "@/components/ui/segmented-control"
import { Skeleton } from "@/components/ui/skeleton"
import { Switch } from "@/components/ui/switch"
import { toast } from "@/components/ui/toast"
import { errorMessage } from "@/lib/errors"

const TIMEZONES = Intl.supportedValuesOf("timeZone")

/** Settings that follow you into every server. */
export default function MemberSettingsPage() {
  const settings = useQuery(api.member.settings)
  const update = useMutation(api.member.updateSettings)
  const browserZone = React.useMemo(() => Intl.DateTimeFormat().resolvedOptions().timeZone, [])

  const save = async (changes: Parameters<typeof update>[0], message: string) => {
    try {
      await update(changes)
      toast.add({ title: message, type: "success" })
    } catch (error) {
      toast.add({ title: "Couldn't save", description: errorMessage(error), type: "error" })
    }
  }

  if (!settings) return <Skeleton className="h-80" />

  return (
    <>
      <div className="flex flex-col gap-1">
        <h2 className="text-xl font-medium">Settings</h2>
        <p className="text-sm text-muted-foreground">These apply in every server.</p>
      </div>

      <Card>
        <CardHeader>
          <CardTitle>Your timezone</CardTitle>
          <CardDescription>
            Reminders read times like &quot;at 3pm&quot; or &quot;friday 9am&quot; in this timezone. Without one, Otto
            uses the timezone of the server you&apos;re in.
          </CardDescription>
        </CardHeader>
        <CardContent>
          <Field>
            <FieldLabel htmlFor="member-timezone">Timezone</FieldLabel>
            <Combobox
              items={TIMEZONES}
              value={settings.timezone}
              onValueChange={(tz) => {
                if (tz && tz !== settings.timezone) void save({ timezone: tz as string }, `Timezone set to ${tz}`)
              }}
            >
              <ComboboxInput id="member-timezone" placeholder="Each server's timezone" />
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
            <FieldDescription className="flex flex-wrap items-center gap-x-3 gap-y-1">
              {settings.timezoneSource === "device" && <span>Filled in from this device.</span>}
              {settings.timezone !== browserZone && (
                <Button
                  variant="link"
                  className="h-auto p-0"
                  onClick={() => void save({ timezone: browserZone }, `Timezone set to ${browserZone}`)}
                >
                  Use this device&apos;s ({browserZone})
                </Button>
              )}
              {settings.timezone && (
                <Button
                  variant="link"
                  className="h-auto p-0"
                  onClick={() => void save({ timezone: null }, "Using each server's timezone")}
                >
                  Use each server&apos;s instead
                </Button>
              )}
            </FieldDescription>
          </Field>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>Hide me from leaderboards</CardTitle>
          <CardDescription>
            Leave you off every leaderboard in every server, on the web and in Discord. Your counts keep going, and you
            still see your own stats and ranks.
          </CardDescription>
          <CardAction>
            <Switch
              aria-label="Hide me from leaderboards"
              checked={settings.hideFromLeaderboards}
              onCheckedChange={(on) =>
                void save(
                  { hideFromLeaderboards: on },
                  on ? "You're hidden from leaderboards" : "You're back on leaderboards"
                )
              }
            />
          </CardAction>
        </CardHeader>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>Reminders</CardTitle>
          <CardDescription>
            For /remind, &quot;@Otto remind me&quot; and Remind me about this. Change them in Discord with /remind
            settings.
          </CardDescription>
        </CardHeader>
        <CardContent>
          <FieldGroup>
            <Field>
              <FieldLabel>Where they go off</FieldLabel>
              <SegmentedControl
                aria-label="Where they go off"
                value={settings.reminderDeliver}
                onValueChange={(where) => {
                  if (where !== settings.reminderDeliver) {
                    void save(
                      { reminderDeliver: where },
                      where === "dm" ? "Reminders will come by DM" : "Reminders will go off in the channel"
                    )
                  }
                }}
                options={[
                  { value: "dm", label: "By DM" },
                  { value: "channel", label: "In the channel" },
                ]}
              />
              <FieldDescription>
                Used when you don&apos;t pick one. If your DMs are closed, Otto uses the channel instead.
              </FieldDescription>
            </Field>
            <Field>
              <FieldLabel>Who sees Otto&apos;s reply when you set one</FieldLabel>
              <SegmentedControl
                aria-label="Who sees Otto's reply when you set one"
                value={settings.reminderConfirm}
                onValueChange={(who) => {
                  if (who !== settings.reminderConfirm) {
                    void save(
                      { reminderConfirm: who },
                      who === "everyone" ? "Otto will reply for everyone to see" : "Otto will reply just to you"
                    )
                  }
                }}
                options={[
                  { value: "me", label: "Only me" },
                  { value: "everyone", label: "Everyone" },
                ]}
              />
              <FieldDescription>
                The reply says when Otto will remind you, with your note. You can still choose each time.
                &quot;@Otto remind me&quot; always replies in the channel.
              </FieldDescription>
            </Field>
            <Field orientation="horizontal">
              <FieldContent>
                <FieldLabel htmlFor="private-reminders">Hide the note when it goes off</FieldLabel>
                <FieldDescription>
                  In a channel, Otto only pings you. A Show reminder button opens the note for you alone, for 3 days.
                  DMs always include the note.
                </FieldDescription>
                {settings.privateReminders && settings.reminderConfirm === "everyone" && (
                  <FieldDescription className="flex gap-2">
                    <Icon icon={InformationCircleIcon} aria-hidden className="mt-0.5 size-4 shrink-0" />
                    <span>
                      Hiding only applies when the reminder goes off. When Otto&apos;s reply is for everyone, the
                      channel still sees your note.
                    </span>
                  </FieldDescription>
                )}
              </FieldContent>
              <Switch
                id="private-reminders"
                checked={settings.privateReminders}
                onCheckedChange={(on) =>
                  void save(
                    { privateReminders: on },
                    on ? "Notes stay hidden in channels" : "Notes show in channels again"
                  )
                }
              />
            </Field>
          </FieldGroup>
        </CardContent>
      </Card>

      <AppearanceCard />
    </>
  )
}

type ThemeChoice = "system" | "light" | "dark"

const THEMES = [
  { value: "system", label: "System" },
  { value: "light", label: "Light" },
  { value: "dark", label: "Dark" },
] as const

const noSubscribe = () => () => {}

/** Light, dark, or whatever the device uses. Saved to their account by ThemeSync, like the D shortcut. */
function AppearanceCard() {
  const { theme, setTheme } = useTheme()
  // The saved theme is only known in the browser, so the control waits for it.
  const mounted = React.useSyncExternalStore(
    noSubscribe,
    () => true,
    () => false
  )
  const value: ThemeChoice = theme === "light" || theme === "dark" ? theme : "system"

  return (
    <Card>
      <CardHeader>
        <CardTitle>Appearance</CardTitle>
        <CardDescription>
          Saved to your account, so it follows you to other devices. Press{" "}
          <kbd className="inline-flex h-5 min-w-5 items-center justify-center border px-1 align-middle font-sans text-xs text-foreground">
            D
          </kbd>{" "}
          anywhere to switch between light and dark.
        </CardDescription>
      </CardHeader>
      <CardContent>
        {mounted ? (
          <SegmentedControl aria-label="Theme" value={value} onValueChange={setTheme} options={THEMES} />
        ) : (
          <Skeleton className="h-8 w-48" />
        )}
      </CardContent>
    </Card>
  )
}
