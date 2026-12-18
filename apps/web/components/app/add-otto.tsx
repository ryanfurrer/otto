"use client"

import * as React from "react"
import { Icon } from "@/components/ui/icon"
import { Add01Icon } from "@hugeicons/core-free-icons"

import { Button } from "@/components/ui/button"
import { track } from "@/lib/analytics"
import { DISCORD_CALLBACK_PATH, inviteUrl } from "@/lib/site"

/**
 * Send the browser to Discord to add Otto, coming back to the dashboard
 * afterwards. The redirect needs the page's origin, so it's built on click;
 * the plain link is the fallback.
 */
export function addOtto(guildId?: string) {
  const url = inviteUrl({ guildId, redirectUri: `${window.location.origin}${DISCORD_CALLBACK_PATH}` })
  if (!url) return
  track("add_otto_clicked", { for_server: guildId !== undefined })
  window.location.href = url
}

type ButtonProps = React.ComponentProps<typeof Button>

/** A button that adds Otto: to `guildId` if given, otherwise Discord asks which server. */
export function AddOttoButton({
  guildId,
  children,
  icon = true,
  ...props
}: Omit<ButtonProps, "render" | "onClick"> & { guildId?: string; icon?: boolean }) {
  const href = inviteUrl({ guildId })
  if (!href) {
    return (
      <Button {...props} disabled title="Set NEXT_PUBLIC_DISCORD_CLIENT_ID to enable">
        {children}
      </Button>
    )
  }
  return (
    <Button
      {...props}
      render={<a href={href} />}
      onClick={(event) => {
        // Let cmd/ctrl-click open the plain link in a new tab.
        if (event.metaKey || event.ctrlKey || event.shiftKey) return
        event.preventDefault()
        addOtto(guildId)
      }}
    >
      {icon && <Icon icon={Add01Icon} data-icon="inline-start" />}
      {children ?? "Add Otto to a server"}
    </Button>
  )
}
