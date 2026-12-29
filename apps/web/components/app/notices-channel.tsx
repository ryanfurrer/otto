"use client"

import Link from "next/link"
import { useMutation, useQuery } from "convex/react"
import { api } from "@repo/backend/convex/_generated/api"
import { Alert02Icon } from "@hugeicons/core-free-icons"

import { useGuild } from "@/components/app/guild-context"
import { TEXT_LINK } from "@/components/app/links"
import { NOTIFICATIONS_PATH } from "@/components/app/notifications"
import { ChannelSelect } from "@/components/app/pickers"
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert"
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card"
import { Field, FieldDescription, FieldLabel } from "@/components/ui/field"
import { Icon } from "@/components/ui/icon"
import { Skeleton } from "@/components/ui/skeleton"
import { toast } from "@/components/ui/toast"
import { SECTION_SCROLL_MARGIN } from "@/components/app/section-nav"
import { errorMessage } from "@/lib/errors"
import { cn } from "@/lib/utils"

/** Where the picker is, so the pages the notices show on can link to it. */
export const NOTICES_SETTINGS_ID = "notices"

/**
 * The Settings card for the notices channel: the one channel where Otto posts about things it can't do here
 * (missing permissions, refused posts, limits reached). Off until a manager picks one, and cleared with the
 * picker's clear button. Saves on pick. It links to where the notices show up, and those pages link back here
 * (`NoticesChannelLine`).
 */
export function NoticesChannelCard() {
  const { guildId, resources, channelName } = useGuild()
  const settings = useQuery(api.guilds.getSettings, { guildId })
  const update = useMutation(api.guilds.updateSettings)
  if (settings === undefined) return <Skeleton className="h-48" />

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
    <Card variant="plain" id={NOTICES_SETTINGS_ID} className={SECTION_SCROLL_MARGIN}>
      <CardHeader>
        <CardTitle>Notices channel</CardTitle>
        <CardDescription className="text-pretty">
          Pick one channel for Otto to post in when something it does here isn&apos;t working: it&apos;s missing a permission, a
          post was refused, or the server used up a limit. Otto posts one short message per problem, and again only if
          it&apos;s still broken a day later. Off until you pick a channel.
        </CardDescription>
      </CardHeader>
      <CardContent className="flex flex-col gap-4">
        <Field>
          <FieldLabel htmlFor="notices-channel">Channel</FieldLabel>
          <div className="max-w-sm">
            <ChannelSelect
              id="notices-channel"
              clearable
              // A deleted channel shows as none, not "#unknown channel".
              value={channel ? channelId : null}
              onChange={(next) => void save(next)}
            />
          </div>
          <FieldDescription className="max-w-prose">
            {channelId
              ? "Everything else stays the same: managers still see each problem under the bell."
              : "Otto doesn't post these anywhere. Managers still see each problem under the bell."}
          </FieldDescription>
        </Field>
        {problem && (
          <Alert variant="warning" className="max-w-prose">
            <Icon icon={Alert02Icon} />
            <AlertTitle>{problem}</AlertTitle>
            <AlertDescription>
              {channel
                ? "Give Otto Send Messages and Embed Links there, or pick another channel. Otto doesn't make a notice about this."
                : "Pick another one, or clear it."}
            </AlertDescription>
          </Alert>
        )}
        <p className="text-sm text-pretty text-muted-foreground">
          See what Otto has told you in{" "}
          <Link href={NOTIFICATIONS_PATH} className={TEXT_LINK}>
            Notifications
          </Link>
          , where you can also choose which ones Otto DMs you.
        </p>
      </CardContent>
    </Card>
  )
}

/**
 * One muted line for the pages where a notice shows (the permissions banner, post problems): where Otto also
 * posts it, and a link to the setting. The setting's card links back.
 */
export function NoticesChannelLine({ className }: { className?: string }) {
  const { guildId, channelName } = useGuild()
  const settings = useQuery(api.guilds.getSettings, { guildId })
  if (settings === undefined) return null
  const channelId = settings.noticesChannelId
  return (
    <p className={cn("text-sm text-pretty text-muted-foreground", className)}>
      {channelId
        ? `Otto also posts this in ${channelName(channelId)}. `
        : "Otto isn't posting this in Discord. "}
      <Link href={`/g/${guildId}/settings#${NOTICES_SETTINGS_ID}`} className={TEXT_LINK}>
        {channelId ? "Change the notices channel in Settings." : "Pick a notices channel in Settings."}
      </Link>
    </p>
  )
}
