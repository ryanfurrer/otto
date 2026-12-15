"use client"

import * as React from "react"
import { Icon } from "@/components/ui/icon"
import { Link04Icon, Tick02Icon } from "@hugeicons/core-free-icons"

import { Button } from "@/components/ui/button"
import { toast } from "@/components/ui/toast"
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip"

/**
 * Copies a server's public leaderboard link, swapping to a checkmark for a
 * moment after it works. Disabled while the leaderboard is private, with a
 * tooltip that says how to make it public.
 */
export function CopyLeaderboardLink({
  guildId,
  guildName,
  isPublic,
  canManage,
  label,
}: {
  guildId: string
  guildName: string
  isPublic: boolean
  canManage: boolean
  /** Show a text label next to the icon; otherwise it's an icon button. */
  label?: string
}) {
  const [copied, setCopied] = React.useState(false)
  const reset = React.useRef<ReturnType<typeof setTimeout>>(undefined)
  React.useEffect(() => () => clearTimeout(reset.current), [])

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(`${window.location.origin}/leaderboard/${guildId}`)
      toast.add({ title: "Copied the leaderboard link", description: guildName, type: "success" })
      setCopied(true)
      clearTimeout(reset.current)
      reset.current = setTimeout(() => setCopied(false), 2000)
    } catch {
      toast.add({ title: "Couldn't copy the link", type: "error" })
    }
  }

  const hint = isPublic
    ? copied
      ? "Copied"
      : "Copy the public leaderboard link"
    : canManage
      ? "The leaderboard is private. Turn on Show leaderboard publicly in Settings to share it."
      : "The leaderboard is private. A bot manager can make it public."
  const icon = <Icon icon={copied ? Tick02Icon : Link04Icon} data-icon={label ? "inline-start" : undefined} />

  return (
    <Tooltip>
      {/* A disabled button doesn't get hover events, so the wrapper carries the tooltip. */}
      <TooltipTrigger render={<span tabIndex={isPublic ? -1 : 0} className="inline-flex" />}>
        {label ? (
          <Button variant="outline" disabled={!isPublic} onClick={copy}>
            {icon}
            {copied ? "Copied" : label}
          </Button>
        ) : (
          <Button variant="ghost" size="icon" aria-label={hint} disabled={!isPublic} onClick={copy}>
            {icon}
          </Button>
        )}
      </TooltipTrigger>
      <TooltipContent className="max-w-64">{hint}</TooltipContent>
    </Tooltip>
  )
}
