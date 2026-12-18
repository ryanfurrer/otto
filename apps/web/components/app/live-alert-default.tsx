"use client"

import * as React from "react"
import { useMutation, useQuery } from "convex/react"
import { api } from "@repo/backend/convex/_generated/api"
import { allowOttoText, FEATURE_NEEDS } from "@repo/backend/convex/lib/postProblems"
import { Alert02Icon } from "@hugeicons/core-free-icons"

import { useGuild } from "@/components/app/guild-context"
import { ChannelSelect } from "@/components/app/pickers"
import { Alert, AlertAction, AlertDescription, AlertTitle } from "@/components/ui/alert"
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog"
import { Button } from "@/components/ui/button"
import { Field, FieldDescription, FieldGroup, FieldLabel } from "@/components/ui/field"
import { Icon } from "@/components/ui/icon"
import { Skeleton } from "@/components/ui/skeleton"
import { toast } from "@/components/ui/toast"
import { errorMessage } from "@/lib/errors"

/**
 * The server's default channel for new live alerts, and whether Otto can use it:
 * - `loading` until the settings and Discord's channels arrive.
 * - `none` when no default is set.
 * - `ok` when Otto can post there.
 * - `missing` when the channel was deleted. It counts as no default everywhere;
 *   the stored id stays until a manager picks another channel or clears it.
 * - `noAccess` when Otto lacks View Channel, Send Messages or Embed Links there.
 * Only `ok` pre-fills new alerts; otherwise they start with no channel, like before.
 */
export type LiveAlertDefault =
  { status: "loading" | "none"; channelId: null } | { status: "ok" | "missing" | "noAccess"; channelId: string }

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
function liveAlertDefaultProblem(value: LiveAlertDefault, channelName: (id: string) => string) {
  if (value.status === "missing") return "The default channel was deleted"
  if (value.status === "noAccess") return `Otto can't post in ${channelName(value.channelId)}`
  return null
}

/**
 * The top of the Live alerts page: the default channel for new alerts (saves on pick),
 * a warning if Otto can't use it, and moving every alert there.
 */
export function LiveAlertDefaultSetting({
  value,
  alerts,
}: {
  value: LiveAlertDefault
  /** The page's alerts, to count the ones posting somewhere else. */
  alerts: { channelId: string }[] | undefined
}) {
  const { guildId, channelName } = useGuild()
  const settings = useQuery(api.guilds.getSettings, { guildId })
  const update = useMutation(api.guilds.updateSettings)
  const moveAll = useMutation(api.streams.moveAll)
  const [moving, setMoving] = React.useState(false)

  if (settings === undefined) return <Skeleton className="h-24 max-w-sm" />

  const problem = liveAlertDefaultProblem(value, channelName)
  const elsewhere = value.status === "ok" ? (alerts ?? []).filter((a) => a.channelId !== value.channelId).length : 0

  const save = async (channelId: string | null) => {
    try {
      await update({ guildId, liveAlertChannelId: channelId })
      toast.add({
        title: channelId ? `Live alerts default to ${channelName(channelId)}` : "Live alerts have no default channel",
        type: "success",
      })
    } catch (error) {
      toast.add({ title: "Couldn't save", description: errorMessage(error), type: "error" })
    }
  }

  return (
    <FieldGroup className="gap-4">
      <Field>
        <FieldLabel htmlFor="live-alert-channel">Default channel</FieldLabel>
        <div className="max-w-sm">
          <ChannelSelect
            id="live-alert-channel"
            clearable
            // A deleted default shows as none, not "#unknown channel".
            value={value.status === "missing" ? null : settings.liveAlertChannelId}
            onChange={(channelId) => void save(channelId)}
          />
        </div>
        <FieldDescription className="max-w-prose">
          New alerts start here, and <code className="text-foreground">/streams add</code> uses it when no channel is
          given. Alerts you already have keep their channel.
        </FieldDescription>
      </Field>
      {problem && (
        <Alert variant="warning" className="max-w-prose">
          <Icon icon={Alert02Icon} />
          <AlertTitle>{problem}</AlertTitle>
          <AlertDescription>
            {value.status === "noAccess"
              ? `${allowOttoText(FEATURE_NEEDS.liveAlerts, channelName(value.channelId))} Or pick another channel. Until then, new alerts start with no channel.`
              : "Pick another one, or clear it."}
          </AlertDescription>
          {value.status === "missing" && (
            // The picker shows no channel and hides its clear button, so clearing lives here.
            <AlertAction>
              <Button size="sm" variant="outline" onClick={() => void save(null)}>
                Clear
              </Button>
            </AlertAction>
          )}
        </Alert>
      )}
      {elsewhere > 0 && value.status === "ok" && (
        <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
          <p className="text-sm text-pretty text-muted-foreground">
            {elsewhere} {elsewhere === 1 ? "alert posts" : "alerts post"} in another channel.
          </p>
          <Button variant="outline" size="sm" onClick={() => setMoving(true)}>
            Move all alerts here
          </Button>
          <AlertDialog open={moving} onOpenChange={setMoving}>
            <AlertDialogContent>
              <AlertDialogHeader>
                <AlertDialogTitle>Move all alerts to {channelName(value.channelId)}?</AlertDialogTitle>
                <AlertDialogDescription>
                  {elsewhere} {elsewhere === 1 ? "alert posts" : "alerts post"} in another channel now. Every alert will
                  post in {channelName(value.channelId)}. Their pings and messages stay the same.
                </AlertDialogDescription>
              </AlertDialogHeader>
              <AlertDialogFooter>
                <AlertDialogCancel>Cancel</AlertDialogCancel>
                <AlertDialogAction
                  onClick={async () => {
                    try {
                      const { moved } = await moveAll({ guildId, channelId: value.channelId })
                      toast.add({
                        title: `Moved ${moved} ${moved === 1 ? "alert" : "alerts"} to ${channelName(value.channelId)}`,
                        type: "success",
                      })
                    } catch (error) {
                      toast.add({ title: "Couldn't move alerts", description: errorMessage(error), type: "error" })
                    }
                  }}
                >
                  Move alerts
                </AlertDialogAction>
              </AlertDialogFooter>
            </AlertDialogContent>
          </AlertDialog>
        </div>
      )}
    </FieldGroup>
  )
}
