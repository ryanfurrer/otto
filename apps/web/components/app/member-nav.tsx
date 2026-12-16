import { Bookmark02Icon, Globe02Icon, Home01Icon, Settings02Icon } from "@hugeicons/core-free-icons"

import type { NavGroup } from "@/components/app/app-shell"

/**
 * The member-mode sidebar: your own pages, then the server you're looking at.
 * Its admin pages are one click away in the Admin tab. Signed out, only the
 * server's group shows.
 */
export function memberGroups({
  signedIn,
  server,
}: {
  signedIn: boolean
  server?: { guildId: string; name: string }
}): NavGroup[] {
  const groups: NavGroup[] = []
  if (signedIn) {
    groups.push({
      label: null,
      items: [
        { href: "/me", label: "Home", icon: Home01Icon },
        { href: "/me/saved", label: "Saved", icon: Bookmark02Icon },
        { href: "/me/settings", label: "Settings", icon: Settings02Icon },
      ],
    })
  }
  if (server) {
    groups.push({
      label: server.name,
      items: [{ href: `/hub/${server.guildId}`, label: "Server Hub", icon: Globe02Icon }],
    })
  }
  return groups
}
