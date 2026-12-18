"use client"

import Link from "next/link"
import { useQuery } from "convex/react"
import { api } from "@repo/backend/convex/_generated/api"
import { Alert02Icon } from "@hugeicons/core-free-icons"

import { useGuild } from "@/components/app/guild-context"
import { TEXT_LINK } from "@/components/app/links"
import { Alert, AlertAction, AlertDescription, AlertTitle } from "@/components/ui/alert"
import { Button } from "@/components/ui/button"
import { Icon } from "@/components/ui/icon"

/** Where Settings' "Live alerts" card is, for links from the Live alerts page. */
export const LIVE_ALERT_SETTINGS_ID = "live-alerts"

/**
 * The server's default channel for new live alerts, and whether Otto can use it:
 * - `loading` until the settings and Discord's channels arrive.
 * - `none` when no default is set.
 * - `ok` when Otto can post there.
 * - `missing` when the channel was deleted.
 * - `noAccess` when Otto lacks View Channel, Send Messages or Embed Links there.
 * Only `ok` pre-fills new alerts; otherwise they start with no channel, like before.
 */
export type LiveAlertDefault =
  | { status: "loading" | "none"; channelId: null }
  | { status: "ok" | "missing" | "noAccess"; channelId: string }

export function useLiveAlertDefault(): LiveAlertDefault {
  const { guildId, resources } = useGuild()
  const settings = useQuery(api.guilds.getSettings, { guildId })
  if (settings === undefined) return { status: "loading", channelId: null }
  const channelId = settings.liveAlertChannelId
  if (!channelId) return { status: "none", channelId: null }
  if (!resources) return { status: "loading", channelId: null }
  const channel = resources.channels.find((c) => c.id === channelId)
  if (!channel) return { status: "missing", channelId }
  return { status: channel.postable ? "ok" : "noAccess", channelId }
}

/** The warning's title for a default Otto can't use, or null when it can. */
export function liveAlertDefaultProblem(value: LiveAlertDefault, channelName: (id: string) => string) {
  if (value.status === "missing") return "The default channel for live alerts was deleted"
  if (value.status === "noAccess") return `Otto can't post in ${channelName(value.channelId)}`
  return null
}

/**
 * For the Live alerts page: a warning when the default channel can't be used,
 * with a way to Settings to pick another.
 */
export function LiveAlertDefaultWarning({ value }: { value: LiveAlertDefault }) {
  const { guildId, channelName } = useGuild()
  const problem = liveAlertDefaultProblem(value, channelName)
  if (!problem) return null
  return (
    <Alert variant="warning">
      <Icon icon={Alert02Icon} />
      <AlertTitle>{problem}</AlertTitle>
      <AlertDescription>
        {value.status === "noAccess"
          ? "It's the default channel for new live alerts, but Otto needs Send Messages and Embed Links there. Until then, pick a channel for each new alert."
          : "Pick a new default in Settings. Until then, pick a channel for each new alert."}
      </AlertDescription>
      <AlertAction>
        <Button
          size="sm"
          variant="outline"
          render={<Link href={`/g/${guildId}/settings#${LIVE_ALERT_SETTINGS_ID}`} />}
        >
          Open Settings
        </Button>
      </AlertAction>
    </Alert>
  )
}

/** For the Live alerts page: one muted line with the default channel and a link to change it. */
export function LiveAlertDefaultStatus({ value }: { value: LiveAlertDefault }) {
  const { guildId, channelName } = useGuild()
  if (value.status !== "ok" && value.status !== "none") return null
  const [status, link] =
    value.status === "ok"
      ? [`New alerts post in ${channelName(value.channelId)} unless you pick another channel.`, "Change this in Settings"]
      : ["New alerts don't have a default channel.", "Pick one in Settings"]
  return (
    <p className="max-w-prose text-sm text-pretty text-muted-foreground">
      {status}{" "}
      <Link href={`/g/${guildId}/settings#${LIVE_ALERT_SETTINGS_ID}`} className={TEXT_LINK}>
        {link}
      </Link>
      .
    </p>
  )
}
