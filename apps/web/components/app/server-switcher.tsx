"use client"

import * as React from "react"
import Link from "next/link"
import { useRouter } from "next/navigation"
import { Combobox as ComboboxPrimitive } from "@base-ui/react"
import { useAction, useQuery } from "convex/react"
import { api } from "@repo/backend/convex/_generated/api"
import { Icon } from "@/components/ui/icon"
import { PlusSignIcon, ServerStack01Icon, UnfoldMoreIcon } from "@hugeicons/core-free-icons"

import { GuildAvatar } from "@/components/app/guild-avatar"
import {
  Combobox,
  ComboboxContent,
  ComboboxEmpty,
  ComboboxInput,
  ComboboxItem,
  ComboboxList,
  ComboboxSeparator,
} from "@/components/ui/combobox"
import { SidebarMenuButton } from "@/components/ui/sidebar"

type Server = { guildId: string; name: string; iconUrl?: string }

/** Links under a server switcher's list. */
export const switcherFooterLink =
  "flex min-h-7 items-center gap-2 rounded-xl px-2 py-1.5 text-sm text-muted-foreground outline-hidden hover:bg-accent hover:text-accent-foreground focus-visible:bg-accent [&_svg]:size-4"

/**
 * The server's name in the sidebar header. Opens a searchable list of the
 * other servers you manage.
 */
export function ServerSwitcher({ guildId }: { guildId: string }) {
  const router = useRouter()
  const settings = useQuery(api.guilds.getSettings, { guildId })
  // From your last permission checks: instant, and refreshed when the list opens.
  const managed = useQuery(api.access.managedGuilds, {})
  const refresh = useAction(api.access.myGuilds)
  const lastRefresh = React.useRef(0)

  const name = settings?.name
  const iconUrl = settings?.iconUrl
  const current = React.useMemo<Server | null>(
    () => (name === undefined ? null : { guildId, name, iconUrl }),
    [guildId, name, iconUrl],
  )
  const servers = React.useMemo(() => {
    const list = managed ?? []
    // Always list the current server, even before its check lands in the cache.
    return current && !list.some((s) => s.guildId === guildId) ? [current, ...list] : list
  }, [managed, current, guildId])

  return (
    <Combobox<Server>
      items={servers}
      value={current}
      itemToStringLabel={(s) => s.name}
      isItemEqualToValue={(a, b) => a.guildId === b.guildId}
      onValueChange={(server) => {
        if (server && server.guildId !== guildId) router.push(`/g/${server.guildId}`)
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
        render={<SidebarMenuButton size="lg" />}
        className="data-popup-open:bg-sidebar-accent"
        aria-label="Switch server"
      >
        <GuildAvatar name={current?.name ?? "…"} iconUrl={current?.iconUrl} className="size-8" />
        <span className="flex min-w-0 flex-1 flex-col text-start leading-tight">
          <span className="truncate font-medium">{current?.name ?? "Loading…"}</span>
          <span className="truncate text-xs text-muted-foreground">Switch server</span>
        </span>
        <Icon icon={UnfoldMoreIcon} className="ms-auto text-muted-foreground" />
      </ComboboxPrimitive.Trigger>
      <ComboboxContent className="min-w-64">
        <ComboboxInput showTrigger={false} placeholder="Search servers" />
        <ComboboxEmpty>No servers found.</ComboboxEmpty>
        <ComboboxList>
          {(server: Server) => (
            <ComboboxItem key={server.guildId} value={server}>
              <GuildAvatar name={server.name} iconUrl={server.iconUrl} className="size-6" />
              <span className="truncate">{server.name}</span>
            </ComboboxItem>
          )}
        </ComboboxList>
        <ComboboxSeparator className="mx-0 my-0" />
        <div className="flex flex-col p-1">
          <Link href="/servers" className={switcherFooterLink}>
            <Icon icon={ServerStack01Icon} />
            All servers
          </Link>
          <Link href="/servers#add-otto" className={switcherFooterLink}>
            <Icon icon={PlusSignIcon} />
            Add Otto to a server
          </Link>
        </div>
      </ComboboxContent>
    </Combobox>
  )
}
