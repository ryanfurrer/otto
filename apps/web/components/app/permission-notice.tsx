"use client"

import { useQuery } from "convex/react"
import { api } from "@repo/backend/convex/_generated/api"
import { Alert02Icon } from "@hugeicons/core-free-icons"

import { AddOttoButton } from "@/components/app/add-otto"
import { useGuild } from "@/components/app/guild-context"
import { NoticesChannelLine } from "@/components/app/notices-channel"
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert"
import { Icon } from "@/components/ui/icon"

/**
 * When Otto's role in this server is missing permissions the server needs
 * (see `convex/lib/permissions.ts` for the list and when each is needed). It
 * sits at the top of every server page, and goes away on its own once the bot
 * reports the new permissions. "Update permissions" opens Discord's authorize
 * page for this server and comes back to the dashboard, like adding Otto does.
 * Shows nothing when there's nothing to fix, or the bot hasn't reported yet.
 *
 * Ask Otto's page passes `context="askOtto"` to show its permissions even for a
 * server that hasn't used it yet.
 */
export function PermissionNotice({ context, className }: { context?: "askOtto"; className?: string }) {
  const { guildId } = useGuild()
  const notices = useQuery(api.guilds.permissionNotices, { guildId, context })
  if (!notices || notices.length === 0) return null

  return (
    <Alert variant="warning" className={className}>
      <Icon icon={Alert02Icon} />
      <AlertTitle>Otto needs more permissions</AlertTitle>
      <AlertDescription className="flex flex-col items-start gap-3">
        <ul className="flex flex-col gap-1">
          {notices.map((notice) => (
            <li key={notice.key}>
              <span className="font-medium text-foreground">{notice.label}</span> (for {notice.feature})
            </li>
          ))}
        </ul>
        <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
          <AddOttoButton guildId={guildId} icon={false} size="sm" variant="outline">
            Update permissions
          </AddOttoButton>
          <p>Someone with Manage Server in Discord has to approve it.</p>
        </div>
        <NoticesChannelLine />
      </AlertDescription>
    </Alert>
  )
}
