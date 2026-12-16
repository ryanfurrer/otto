"use client"

import * as React from "react"
import Link from "next/link"
import { useRouter } from "next/navigation"
import { Combobox as ComboboxPrimitive } from "@base-ui/react"
import { useAction, useConvexAuth, useQuery } from "convex/react"
import { api } from "@repo/backend/convex/_generated/api"
import { Icon } from "@/components/ui/icon"
import { ServerStack01Icon, UnfoldMoreIcon } from "@hugeicons/core-free-icons"

import { GuildAvatar } from "@/components/app/guild-avatar"
import { switcherFooterLink } from "@/components/app/server-switcher"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import {
  Combobox,
  ComboboxContent,
  ComboboxEmpty,
  ComboboxInput,
  ComboboxItem,
  ComboboxList,
  ComboboxSeparator,
} from "@/components/ui/combobox"

type Server = { guildId: string; name: string; iconUrl?: string; canManage: boolean }

/**
 * The server's name in the leaderboard page's header. Signed in, it opens a
 * searchable list of your other servers' leaderboards. Signed out, it's just
 * the name.
 */
export function LeaderboardSwitcher({
  guildId,
  name,
  iconUrl,
  canManage,
}: {
  guildId: string
  name: string
  iconUrl?: string
  canManage: boolean
}) {
  const router = useRouter()
  const { isAuthenticated } = useConvexAuth()
  // From your last permission checks: instant, and refreshed when the list opens.
  const boards = useQuery(api.access.myLeaderboards, isAuthenticated ? {} : "skip")
  const refresh = useAction(api.access.myGuilds)
  const lastRefresh = React.useRef(0)

  const current = React.useMemo<Server>(
    () => ({ guildId, name, iconUrl, canManage }),
    [guildId, name, iconUrl, canManage],
  )
  const servers = React.useMemo(() => {
    const list = boards ?? []
    // Always list this server, even before its check lands in the cache.
    return list.some((s) => s.guildId === guildId) ? list : [current, ...list]
  }, [boards, current, guildId])

  const label = (
    <>
      <GuildAvatar name={name} iconUrl={iconUrl} className="size-6" />
      <span className="max-w-40 truncate font-medium sm:max-w-64">{name}</span>
    </>
  )
  if (!isAuthenticated) return <span className="flex min-w-0 items-center gap-2 px-1">{label}</span>

  return (
    <Combobox<Server>
      items={servers}
      value={servers.find((s) => s.guildId === guildId) ?? current}
      itemToStringLabel={(s) => s.name}
      isItemEqualToValue={(a, b) => a.guildId === b.guildId}
      onValueChange={(server) => {
        if (server && server.guildId !== guildId) router.push(`/leaderboard/${server.guildId}`)
      }}
      onOpenChange={(open) => {
        // Asks Discord about every server, so at most once a minute.
        if (open && Date.now() - lastRefresh.current > 60_000) {
          lastRefresh.current = Date.now()
          refresh({}).catch(() => {})
        }
      }}
    >
      <ComboboxPrimitive.Trigger
        render={<Button variant="ghost" className="min-w-0 gap-2 px-1.5" />}
        className="data-popup-open:bg-muted"
        aria-label={`${name}, switch server`}
      >
        {label}
        <Icon icon={UnfoldMoreIcon} className="text-muted-foreground" />
      </ComboboxPrimitive.Trigger>
      <ComboboxContent className="min-w-72">
        <ComboboxInput showTrigger={false} placeholder="Search servers" />
        <ComboboxEmpty>No servers found.</ComboboxEmpty>
        <ComboboxList>
          {(server: Server) => (
            <ComboboxItem key={server.guildId} value={server}>
              <GuildAvatar name={server.name} iconUrl={server.iconUrl} className="size-6" />
              <span className="truncate">{server.name}</span>
              {server.canManage && (
                <Badge variant="secondary" className="ms-auto">
                  Manager
                </Badge>
              )}
            </ComboboxItem>
          )}
        </ComboboxList>
        <ComboboxSeparator className="mx-0 my-0" />
        <div className="flex flex-col p-1">
          <Link href="/servers" className={switcherFooterLink}>
            <Icon icon={ServerStack01Icon} />
            All servers
          </Link>
        </div>
      </ComboboxContent>
    </Combobox>
  )
}
