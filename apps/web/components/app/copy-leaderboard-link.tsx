"use client"

import * as React from "react"
import { Icon } from "@/components/ui/icon"
import { Link04Icon, Tick02Icon } from "@hugeicons/core-free-icons"

import { Button } from "@/components/ui/button"
import { toast } from "@/components/ui/toast"
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip"
import { track } from "@/lib/analytics"

export type LeaderboardVisibility = "public" | "members" | "managers"

/** Copies a server's Server Hub link and says so in a toast. `copied` is true for a moment after. */
export function useCopyHubLink(guildId: string, guildName: string, tracker?: string) {
  const [copied, setCopied] = React.useState(false)
  const reset = React.useRef<ReturnType<typeof setTimeout>>(undefined)
  React.useEffect(() => () => clearTimeout(reset.current), [])

  const copy = async () => {
    try {
      const query = tracker ? `?tracker=${encodeURIComponent(tracker)}` : ""
      await navigator.clipboard.writeText(`${window.location.origin}/hub/${guildId}${query}`)
      track("server_hub_link_copied", { with_tracker: !!tracker })
      toast.add({ title: "Copied the Server Hub link", description: guildName, type: "success" })
      setCopied(true)
      clearTimeout(reset.current)
      reset.current = setTimeout(() => setCopied(false), 2000)
    } catch {
      toast.add({ title: "Couldn't copy the link", type: "error" })
    }
  }

  return { copied, copy }
}

/**
 * Copies a link to a server's Server Hub (its page with the leaderboards), swapping to a checkmark for a
 * moment after it works. Disabled while only managers can see the
 * leaderboard, with a tooltip that says how to share it.
 */
export function CopyLeaderboardLink({
  guildId,
  guildName,
  visibility,
  canManage,
  label,
  tracker,
  size = "default",
}: {
  guildId: string
  guildName: string
  visibility: LeaderboardVisibility
  canManage: boolean
  /** Open on this tracker's board (its key). Default: the server's first one. */
  tracker?: string
  /** Show a text label next to the icon; otherwise it's an icon button. */
  label?: string
  /** "sm" to sit with small buttons, like in compact list rows. */
  size?: "default" | "sm"
}) {
  const { copied, copy } = useCopyHubLink(guildId, guildName, tracker)
  const shareable = visibility !== "managers"

  const hint = copied
    ? "Copied"
    : visibility === "public"
      ? "Copy the Server Hub link (anyone can open it)"
      : visibility === "members"
        ? "Copy the Server Hub link (members sign in with Discord to see it)"
        : canManage
          ? "Only managers can see the Server Hub. Change who can see it in Settings to share it."
          : "Only managers can see the Server Hub. A bot manager can share it with members."
  const icon = <Icon icon={copied ? Tick02Icon : Link04Icon} data-icon={label ? "inline-start" : undefined} />

  return (
    <Tooltip>
      {/* A disabled button doesn't get hover events, so the wrapper carries the tooltip. */}
      <TooltipTrigger render={<span tabIndex={shareable ? -1 : 0} className="inline-flex" />}>
        {label ? (
          <Button variant="outline" size={size} disabled={!shareable} onClick={copy}>
            {icon}
            {copied ? "Copied" : label}
          </Button>
        ) : (
          <Button
            variant="ghost"
            size={size === "sm" ? "icon-sm" : "icon"}
            aria-label={hint}
            disabled={!shareable}
            onClick={copy}
          >
            {icon}
          </Button>
        )}
      </TooltipTrigger>
      <TooltipContent className="max-w-64">{hint}</TooltipContent>
    </Tooltip>
  )
}
