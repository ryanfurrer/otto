"use client"

import { useQuery } from "convex/react"
import { api } from "@repo/backend/convex/_generated/api"
import { channelNeedsText } from "@repo/backend/convex/lib/postProblems"

import { useGuild } from "@/components/app/guild-context"
import { ChannelSelect, PingRolesPicker } from "@/components/app/pickers"
import { Field, FieldDescription, FieldLabel } from "@/components/ui/field"
import { Input } from "@/components/ui/input"

/** A live alert's form, as the New live alert dialog and Ask Otto's draft fill it in. */
export type LiveAlertForm = { url: string; channelId: string | null; pingRoleIds: string[] }

/**
 * The streamer's channel link (new alerts only: it can't change later), where it
 * posts, and who it pings. Goes inside a FieldGroup.
 */
export function LiveAlertFields({
  value,
  onChange,
  withUrl = true,
  defaultChannelId = null,
  onPickChannel,
}: {
  value: LiveAlertForm
  onChange: (value: LiveAlertForm) => void
  withUrl?: boolean
  /** The server's default channel for live alerts, when Otto can post there. The description says so when it's picked. */
  defaultChannelId?: string | null
  /** Called when the person picks or clears the channel themselves. */
  onPickChannel?: () => void
}) {
  const { guildId } = useGuild()
  const limits = useQuery(api.guilds.listLimits, { guildId })
  return (
    <>
      {withUrl && (
        <Field>
          <FieldLabel htmlFor="stream-url">Channel link</FieldLabel>
          <Input
            id="stream-url"
            required
            value={value.url}
            onChange={(e) => onChange({ ...value, url: e.target.value })}
            placeholder="https://twitch.tv/name"
          />
          <FieldDescription>A Twitch link, or a YouTube link like https://www.youtube.com/@name.</FieldDescription>
        </Field>
      )}
      <Field>
        <FieldLabel htmlFor="stream-channel">Post in</FieldLabel>
        <ChannelSelect
          id="stream-channel"
          value={value.channelId}
          onChange={(channelId) => {
            onPickChannel?.()
            onChange({ ...value, channelId })
          }}
        />
        <FieldDescription>
          {defaultChannelId && value.channelId === defaultChannelId
            ? "The server's default channel for live alerts. "
            : ""}
          {channelNeedsText("liveAlerts")}
        </FieldDescription>
      </Field>
      <Field>
        <FieldLabel htmlFor="stream-ping">Ping</FieldLabel>
        <PingRolesPicker
          id="stream-ping"
          value={value.pingRoleIds}
          onChange={(pingRoleIds) => onChange({ ...value, pingRoleIds })}
        />
        {limits?.pingRoles != null && (
          <FieldDescription>
            Up to {limits.pingRoles} {limits.pingRoles === 1 ? "role" : "roles"}.
          </FieldDescription>
        )}
      </Field>
    </>
  )
}
