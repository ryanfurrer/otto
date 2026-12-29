"use client"

import Link from "next/link"
import { useMutation, useQuery } from "convex/react"
import { api } from "@repo/backend/convex/_generated/api"
import { Alert02Icon } from "@hugeicons/core-free-icons"
import { allowOttoText, POST_PERMISSIONS } from "@repo/backend/convex/lib/postProblems"

import { useGuild } from "@/components/app/guild-context"
import { TEXT_LINK } from "@/components/app/links"
import { NOTIFICATIONS_PATH } from "@/components/app/notifications"
import { ChannelSelect } from "@/components/app/pickers"
import { SettingRow } from "@/components/app/setting-row"
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert"
import { Icon } from "@/components/ui/icon"
import { Skeleton } from "@/components/ui/skeleton"
import { toast } from "@/components/ui/toast"
import { errorMessage } from "@/lib/errors"
import { cn } from "@/lib/utils"

/** Where the picker is, so the pages the notices show on can link to it. */
export const NOTICES_SETTINGS_ID = "notices"

/**
 * The Settings row for the notices channel: the one channel where Otto posts about things it can't do here
 * (missing permissions, refused posts, limits reached). Off until a manager picks one, and cleared with the
 * picker's clear button. Saves on pick. It links to where the notices show up, and those pages link back here
 * (`NoticesChannelLine`).
 */
export function NoticesChannelRow() {
  const { guildId, resources, channelName } = useGuild()
  const settings = useQuery(api.guilds.getSettings, { guildId })
  const update = useMutation(api.guilds.updateSettings)
  if (settings === undefined) return <Skeleton className="h-8" />

  const channelId = settings.noticesChannelId
  const channel = channelId ? resources?.channels.find((c) => c.id === channelId) : undefined
  const problem =
    channelId && resources
      ? !channel
        ? "The notices channel was deleted"
        : !channel.postable
          ? `Otto can't post in ${channelName(channelId)}`
          : null
      : null

  const save = async (next: string | null) => {
    try {
      await update({ guildId, noticesChannelId: next })
      toast.add({
        title: next ? `Otto will post notices in ${channelName(next)}` : "Otto won't post notices in Discord",
        type: "success",
      })
    } catch (error) {
      toast.add({ title: "Couldn't save", description: errorMessage(error), type: "error" })
    }
  }

  return (
    <SettingRow
      id={NOTICES_SETTINGS_ID}
      controlId="notices-channel"
      title="Notices channel"
      help={
        <>
          Where Otto posts when something isn&apos;t working. Also in{" "}
          <Link href={NOTIFICATIONS_PATH} className={TEXT_LINK}>
            Notifications
          </Link>
          .
        </>
      }
      below={
        problem && (
          <Alert variant="warning">
            <Icon icon={Alert02Icon} />
            <AlertTitle>{problem}</AlertTitle>
            <AlertDescription>
              {channel
                ? `${allowOttoText(Object.keys(POST_PERMISSIONS), channelName(channel.id))} Or pick another channel. Otto won't send a notification about this.`
                : "Pick another one, or clear it."}
            </AlertDescription>
          </Alert>
        )
      }
      control="picker"
    >
      <ChannelSelect
        id="notices-channel"
        clearable
        // A deleted channel shows as none, not "#unknown channel".
        value={channel ? channelId : null}
        onChange={(next) => void save(next)}
      />
    </SettingRow>
  )
}

/**
 * One muted line for the pages where a notice shows (the permissions banner, post problems): where Otto also
 * posts it, and a link to the setting. The setting links back.
 */
export function NoticesChannelLine({ className }: { className?: string }) {
  const { guildId, channelName } = useGuild()
  const settings = useQuery(api.guilds.getSettings, { guildId })
  if (settings === undefined) return null
  const channelId = settings.noticesChannelId
  return (
    <p className={cn("text-sm text-pretty text-muted-foreground", className)}>
      {channelId ? `Otto also posts this in ${channelName(channelId)}. ` : "Otto isn't posting this in Discord. "}
      <Link href={`/g/${guildId}/settings#${NOTICES_SETTINGS_ID}`} className={TEXT_LINK}>
        {channelId ? "Change the notices channel in Settings." : "Pick a notices channel in Settings."}
      </Link>
    </p>
  )
}
