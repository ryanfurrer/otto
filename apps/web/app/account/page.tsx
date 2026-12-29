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
import { PageSection } from "@/components/app/page-section"
import { PageTabs } from "@/components/app/page-tabs"
import { SettingRow } from "@/components/app/setting-row"
import { Button } from "@/components/ui/button"
import {
  Combobox,
  ComboboxContent,
  ComboboxEmpty,
  ComboboxInput,
  ComboboxItem,
  ComboboxList,
} from "@/components/ui/combobox"
import { Icon } from "@/components/ui/icon"
import { Item, ItemActions, ItemContent, ItemGroup, ItemMedia, ItemTitle } from "@/components/ui/item"
import { SegmentedControl } from "@/components/ui/segmented-control"
import { Skeleton } from "@/components/ui/skeleton"
import { Switch } from "@/components/ui/switch"
import { toast } from "@/components/ui/toast"
import { trackSettings } from "@/lib/analytics"
import { errorMessage } from "@/lib/errors"
import { cn } from "@/lib/utils"

const TIMEZONES = Intl.supportedValuesOf("timeZone")

/**
 * Settings that follow you into every server and every mode (Admin, Member and the staff area). Opened
 * from the account menu or the bottom of the sidebar. Server settings stay on each server's Settings page.
 */
export default function AccountSettingsPage() {
  const settings = useQuery(api.member.settings)
  const update = useMutation(api.member.updateSettings)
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

  if (!settings) return <Skeleton className="h-80 max-w-2xl" />
  // A reply for everyone already showed the note, so it isn't hidden when it goes off either.
  const replyForEveryone = settings.reminderConfirm === "everyone"

  const general = (
    <>
      <p className="max-w-prose text-sm text-pretty text-muted-foreground">These follow you into every server.</p>

      <DiscordAccount />

      <PageSection id="preferences" title="Preferences">
        <ThemeRow />
        <SettingRow
          id="leaderboards"
          controlId="hide-from-leaderboards"
          title="Hide me from leaderboards"
          help="On the web and in Discord. You keep your counts and still see your own ranks."
        >
          <Switch
            id="hide-from-leaderboards"
            checked={settings.hideFromLeaderboards}
            onCheckedChange={(on) =>
              void save(
                { hideFromLeaderboards: on },
                on ? "You're hidden from leaderboards" : "You're back on leaderboards"
              )
            }
          />
        </SettingRow>
      </PageSection>

      <FavoriteServers />
    </>
  )

  const reminders = (
    <PageSection
      id="reminders"
      title="Reminders"
      titleHidden
      intro="Your defaults for new reminders. You can also change them with /remind settings in Discord."
    >
      <SettingRow
        id="timezone"
        controlId="member-timezone"
        title="Your timezone"
        help={<>For times like &quot;at 3pm&quot;. Without one, Otto uses the server&apos;s.</>}
        below={
          (settings.timezone || settings.timezone !== browserZone) && (
            <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-sm text-muted-foreground">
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
            </div>
          )
        }
        control="picker"
      >
        <Combobox
          items={TIMEZONES}
          value={settings.timezone}
          onValueChange={(tz) => {
            if (tz && tz !== settings.timezone) void save({ timezone: tz as string }, `Timezone set to ${tz}`)
          }}
        >
          <ComboboxInput id="member-timezone" placeholder="Each server's timezone" className="w-full" />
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
      <SettingRow
        title="Where they go off"
        help="If your DMs are closed, Otto uses the channel instead."
        control="choices"
      >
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
      </SettingRow>
      <SettingRow
        title="Who sees Otto's reply when you set one"
        help={<>The reply includes your note. &quot;@Otto remind me&quot; always replies for everyone.</>}
        control="choices"
      >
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
      </SettingRow>
      {/* Only channel reminders hide anything. The saved value stays either way. */}
      {settings.reminderDeliver === "channel" && (
        <SettingRow
          controlId="private-reminders"
          title="Hide the note when it goes off"
          help={
            replyForEveryone
              ? "Your note is already shown when you set it."
              : "Otto only pings you. A Show reminder button opens the note for you alone, for 3 days."
          }
          disabled={replyForEveryone}
        >
          <Switch
            id="private-reminders"
            checked={settings.privateReminders && !replyForEveryone}
            disabled={replyForEveryone}
            onCheckedChange={(on) =>
              void save({ privateReminders: on }, on ? "Notes stay hidden in channels" : "Notes show in channels again")
            }
          />
        </SettingRow>
      )}
    </PageSection>
  )

  return (
    <div className="max-w-2xl">
      <PageTabs
        aria-label="Account settings"
        centered
        tabs={[
          { value: "general", label: "General", content: general },
          { value: "reminders", label: "Reminders", content: reminders },
        ]}
      />
    </div>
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
function ThemeRow() {
  const { theme, setTheme } = useTheme()
  // The saved theme is only known in the browser, so the control waits for it.
  const mounted = React.useSyncExternalStore(
    noSubscribe,
    () => true,
    () => false
  )
  const value: ThemeChoice = theme === "light" || theme === "dark" ? theme : "system"

  return (
    <SettingRow
      id="appearance"
      title="Theme"
      help={
        <>
          Follows you to other devices. Press{" "}
          <kbd className="inline-flex h-5 min-w-5 items-center justify-center border px-1 align-middle font-sans text-xs text-foreground">
            D
          </kbd>{" "}
          anywhere to switch it.
        </>
      }
      control="choices"
    >
      {mounted ? (
        <SegmentedControl aria-label="Theme" value={value} onValueChange={setTheme} options={THEMES} />
      ) : (
        <Skeleton className="h-8 w-48" />
      )}
    </SettingRow>
  )
}

/**
 * Who they're signed in as. The name and picture come from Discord, so they can't be changed here. Staff
 * see the email they also sign in to the staff area with (their own, already shown on the Staff page).
 */
function DiscordAccount() {
  const me = useQuery(api.users.me)
  const staff = useQuery(api.staff.status, me ? {} : "skip")
  const { signOut } = useAuthActions()
  const router = useRouter()

  return (
    <PageSection id="discord" title="Discord account" intro="Your name and picture update each time you sign in.">
      <div className="flex flex-col gap-6">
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
      </div>
    </PageSection>
  )
}

/**
 * The servers they starred, which come first on Home, Your servers and in the server switcher. Starring
 * happens on those pages; this lists them in one place to unstar.
 */
function FavoriteServers() {
  const servers = useQuery(api.access.myServers)
  const favoriteIds = useQuery(api.member.favorites)
  const favorites =
    servers && favoriteIds ? servers.filter((server) => favoriteIds.includes(server.guildId)) : undefined

  return (
    <PageSection
      id="favorites"
      title="Favorite servers"
      intro={
        <>
          They come first in your server lists. Star a server on{" "}
          <Link href="/me" className={TEXT_LINK}>
            Home
          </Link>{" "}
          or{" "}
          <Link href="/servers" className={TEXT_LINK}>
            Your servers
          </Link>{" "}
          to add it.
        </>
      }
    >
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
    </PageSection>
  )
}
