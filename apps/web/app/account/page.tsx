"use client"

import * as React from "react"
import Link from "next/link"
import { useRouter } from "next/navigation"
import { useMutation, useQuery } from "convex/react"
import { useAuthActions } from "@convex-dev/auth/react"
import { useTheme } from "next-themes"
import { api } from "@repo/backend/convex/_generated/api"
import { Logout01Icon } from "@hugeicons/core-free-icons"

import { FavoriteButton } from "@/components/app/favorite"
import { GuildAvatar, UserAvatar } from "@/components/app/guild-avatar"
import { TEXT_LINK } from "@/components/app/links"
import { SECTION_SCROLL_MARGIN, SectionNavLayout, type Section } from "@/components/app/section-nav"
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
import { Item, ItemActions, ItemContent, ItemGroup, ItemMedia, ItemTitle } from "@/components/ui/item"
import { SegmentedControl } from "@/components/ui/segmented-control"
import { Skeleton } from "@/components/ui/skeleton"
import { Switch } from "@/components/ui/switch"
import { toast } from "@/components/ui/toast"
import { trackSettings } from "@/lib/analytics"
import { errorMessage } from "@/lib/errors"
import { cn } from "@/lib/utils"
import { useScrollToHash } from "@/lib/use-scroll-to-hash"

const TIMEZONES = Intl.supportedValuesOf("timeZone")

const SECTIONS: Section[] = [
  { id: "discord", label: "Discord account" },
  { id: "appearance", label: "Appearance" },
  { id: "timezone", label: "Timezone" },
  { id: "reminders", label: "Reminders" },
  { id: "leaderboards", label: "Leaderboards" },
  { id: "favorites", label: "Favorites" },
]

/**
 * Settings that follow you into every server and every mode (Admin, Member and the staff area). Opened
 * from the account menu or the bottom of the sidebar. Server settings stay on each server's Settings page.
 */
export default function AccountSettingsPage() {
  const settings = useQuery(api.member.settings)
  const update = useMutation(api.member.updateSettings)
  useScrollToHash(!!settings)
  const browserZone = React.useMemo(() => Intl.DateTimeFormat().resolvedOptions().timeZone, [])

  const save = async (changes: Parameters<typeof update>[0], message: string) => {
    try {
      await update(changes)
      trackSettings("account", changes)
      toast.add({ title: message, type: "success" })
    } catch (error) {
      toast.add({ title: "Couldn't save", description: errorMessage(error), type: "error" })
    }
  }

  if (!settings) return <Skeleton className="h-80 max-w-4xl" />
  // A reply for everyone already showed the note, so it isn't hidden when it goes off either.
  const replyForEveryone = settings.reminderConfirm === "everyone"

  return (
    <SectionNavLayout sections={SECTIONS} className="max-w-4xl">
      <p className="max-w-prose text-sm text-pretty text-muted-foreground">
        These follow you into every server. Each server&apos;s own settings are on its Settings page.
      </p>

      <DiscordAccountCard />

      <AppearanceCard />

      <Card variant="plain" id="timezone" className={SECTION_SCROLL_MARGIN}>
        <CardHeader>
          <CardTitle>Your timezone</CardTitle>
          <CardDescription>
            Reminders read times like &quot;at 3pm&quot; or &quot;friday 9am&quot; in this timezone. Without one, Otto
            uses the timezone of the server you&apos;re in.
          </CardDescription>
        </CardHeader>
        <CardContent>
          <Field>
            <FieldLabel htmlFor="member-timezone" className="sr-only">
              Timezone
            </FieldLabel>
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
                <button
                  type="button"
                  className={cn(TEXT_LINK, "cursor-pointer")}
                  onClick={() => void save({ timezone: browserZone }, `Timezone set to ${browserZone}`)}
                >
                  Use this device&apos;s timezone ({browserZone})
                </button>
              )}
              {settings.timezone && (
                <button
                  type="button"
                  className={cn(TEXT_LINK, "cursor-pointer")}
                  onClick={() => void save({ timezone: null }, "Using each server's timezone")}
                >
                  Use each server&apos;s instead
                </button>
              )}
            </FieldDescription>
          </Field>
        </CardContent>
      </Card>

      <Card variant="plain" id="reminders" className={SECTION_SCROLL_MARGIN}>
        <CardHeader>
          <CardTitle>Reminders</CardTitle>
          <CardDescription>
            These apply to /remind, &quot;@Otto remind me&quot; and Remind me about this. You can also change them with
            /remind settings in Discord.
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
                The reply says when Otto will remind you, with your note. You can still choose each time. &quot;@Otto
                remind me&quot; always replies for everyone.
              </FieldDescription>
            </Field>
            {/* Only channel reminders hide anything. The saved value stays either way. */}
            {settings.reminderDeliver === "channel" && (
              <Field orientation="horizontal" data-disabled={replyForEveryone}>
                <FieldContent>
                  <FieldLabel htmlFor="private-reminders">Hide the note when it goes off</FieldLabel>
                  <FieldDescription>
                    Otto only pings you. A Show reminder button opens the note for you alone, for 3 days.
                  </FieldDescription>
                  {replyForEveryone && <FieldDescription>Your note is already shown when you set it.</FieldDescription>}
                </FieldContent>
                <Switch
                  id="private-reminders"
                  checked={settings.privateReminders && !replyForEveryone}
                  disabled={replyForEveryone}
                  onCheckedChange={(on) =>
                    void save(
                      { privateReminders: on },
                      on ? "Notes stay hidden in channels" : "Notes show in channels again"
                    )
                  }
                />
              </Field>
            )}
          </FieldGroup>
        </CardContent>
      </Card>

      <Card variant="plain" id="leaderboards" className={SECTION_SCROLL_MARGIN}>
        <CardHeader>
          <CardTitle>Hide me from leaderboards</CardTitle>
          <CardDescription>
            Keeps you off every leaderboard in every server, on the web and in Discord. Your counts keep going, and you
            still see your own stats and ranks on{" "}
            <Link href="/me" className={TEXT_LINK}>
              Home
            </Link>
            .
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

      <FavoritesCard />
    </SectionNavLayout>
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
    <Card variant="plain" id="appearance" className={SECTION_SCROLL_MARGIN}>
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

/**
 * Who they're signed in as. The name and picture come from Discord, so they can't be changed here. Staff
 * see the email they also sign in to the staff area with (their own, already shown on the Staff page).
 */
function DiscordAccountCard() {
  const me = useQuery(api.users.me)
  const staff = useQuery(api.staff.status, me ? {} : "skip")
  const { signOut } = useAuthActions()
  const router = useRouter()

  return (
    <Card variant="plain" id="discord" className={SECTION_SCROLL_MARGIN}>
      <CardHeader>
        <CardTitle>Discord account</CardTitle>
        <CardDescription>
          You sign in to Otto with Discord. Your name and picture come from Discord, and update each time you sign in.
        </CardDescription>
      </CardHeader>
      <CardContent className="flex flex-col gap-6">
        {/* Sign out sits with who's signed in: beside them on wide screens, under them on phones. */}
        <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
          {me ? (
            <div className="flex min-w-0 items-center gap-3">
              <UserAvatar name={me.name} avatarUrl={me.avatarUrl} className="size-10" />
              <div className="flex min-w-0 flex-col gap-1">
                <p className="trim-y truncate text-sm font-medium">{me.name}</p>
                {me.username && me.username !== me.name && (
                  <p className="trim-y truncate text-sm text-muted-foreground">@{me.username}</p>
                )}
              </div>
            </div>
          ) : (
            <Skeleton className="h-10 w-48" />
          )}
          <Button
            variant="outline"
            className="shrink-0 self-start sm:self-auto"
            onClick={async () => {
              await signOut()
              router.push("/")
            }}
          >
            <Icon icon={Logout01Icon} data-icon="inline-start" />
            Sign out
          </Button>
        </div>
        {staff?.email && (
          <p className="max-w-prose text-sm text-pretty text-muted-foreground">
            You can also sign in to the staff area with <span className="wrap-anywhere">{staff.email}</span> and your
            password. Change them on{" "}
            <Link href="/staff/people" className={TEXT_LINK}>
              Staff
            </Link>
            .
          </p>
        )}
      </CardContent>
    </Card>
  )
}

/**
 * The servers they starred, which come first on Home, Your servers and in the server switcher. Starring
 * happens on those pages; this lists them in one place to unstar.
 */
function FavoritesCard() {
  const servers = useQuery(api.access.myServers)
  const favoriteIds = useQuery(api.member.favorites)
  const favorites =
    servers && favoriteIds ? servers.filter((server) => favoriteIds.includes(server.guildId)) : undefined

  return (
    <Card variant="plain" id="favorites" className={SECTION_SCROLL_MARGIN}>
      <CardHeader>
        <CardTitle>Favorite servers</CardTitle>
        <CardDescription>
          They come first on{" "}
          <Link href="/me" className={TEXT_LINK}>
            Home
          </Link>
          ,{" "}
          <Link href="/servers" className={TEXT_LINK}>
            Your servers
          </Link>{" "}
          and in the server switcher. Star a server on Home or Your servers to add it.
        </CardDescription>
      </CardHeader>
      <CardContent>
        {favorites === undefined ? (
          <Skeleton className="h-16" />
        ) : favorites.length === 0 ? (
          <p className="text-sm text-muted-foreground">No favorites yet.</p>
        ) : (
          <ItemGroup>
            {favorites.map((server) => (
              <Item key={server.guildId} variant="outline">
                <ItemMedia>
                  <GuildAvatar name={server.name} iconUrl={server.iconUrl} className="size-8" />
                </ItemMedia>
                <ItemContent className="min-w-0">
                  <ItemTitle className="truncate">{server.name}</ItemTitle>
                </ItemContent>
                <ItemActions>
                  <FavoriteButton guildId={server.guildId} name={server.name} favorite />
                </ItemActions>
              </Item>
            ))}
          </ItemGroup>
        )}
      </CardContent>
    </Card>
  )
}
