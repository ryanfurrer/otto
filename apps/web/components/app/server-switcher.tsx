"use client"

import * as React from "react"
import Link from "next/link"
import { useRouter } from "next/navigation"
import { Combobox as ComboboxPrimitive } from "@base-ui/react"
import { useAction, useConvexAuth, useQuery } from "convex/react"
import { api } from "@repo/backend/convex/_generated/api"
import { Icon } from "@/components/ui/icon"
import {
  ArrowUpRight01Icon,
  Home01Icon,
  Add01Icon,
  ServerStack01Icon,
  UnfoldMoreIcon,
} from "@hugeicons/core-free-icons"

import { StarGlyph } from "@/components/app/favorite"
import { GuildAvatar } from "@/components/app/guild-avatar"
import type { Mode } from "@/components/app/mode"
import {
  Combobox,
  ComboboxCollection,
  ComboboxContent,
  ComboboxEmpty,
  ComboboxGroup,
  ComboboxInput,
  ComboboxItem,
  ComboboxLabel,
  ComboboxList,
  ComboboxSeparator,
} from "@/components/ui/combobox"
import { SidebarMenuButton } from "@/components/ui/sidebar"

type Server = {
  guildId: string
  name: string
  iconUrl?: string
  canManage: boolean
  hubOpen: boolean
  /** Starred on /me or /servers. Favorites come first (the list arrives sorted). */
  favorite?: boolean
}
type ServerGroup = { label: string; items: Server[] }

/** The member home, listed first in Member mode's switcher. */
const HOME: Server = { guildId: "home", name: "Home", canManage: false, hubOpen: true }

/** The search box shows once someone is in more servers than this. */
const SEARCH_AFTER = 8

/** Links under a server switcher's list. */
export const switcherFooterLink =
  "flex min-h-7 items-center gap-2 rounded-xl px-2 py-1.5 text-sm text-muted-foreground outline-hidden hover:bg-accent hover:text-accent-foreground focus-visible:bg-accent [&_svg]:size-4"

export const hubHref = (guildId: string) => `/hub/${guildId}`
export const manageHref = (guildId: string) => `/g/${guildId}`

/**
 * The server switcher at the top of the sidebar, under the Admin / Member
 * tabs. It lists only the current mode's servers: in Admin mode the servers
 * you manage (each with a link to its Server Hub), opening their dashboard;
 * in Member mode your home and every server whose Server Hub you can open.
 * Signed out (on a public Server Hub) it's just the name.
 */
export function ServerSwitcher({
  mode,
  guildId,
  current,
}: {
  mode: Mode
  /** The server this page is about, if any. */
  guildId?: string
  current?: { name: string; iconUrl?: string } | null
}) {
  const router = useRouter()
  const { isAuthenticated } = useConvexAuth()
  // From your last permission checks: instant, and refreshed when the list opens.
  const servers = useQuery(api.access.myServers, isAuthenticated ? {} : "skip")
  const refresh = useAction(api.access.myGuilds)
  const lastRefresh = React.useRef(0)

  const groups = React.useMemo<ServerGroup[]>(() => {
    const list: Server[] = [...(servers ?? [])]
    // Always list the current server, even before its check lands in the cache.
    if (guildId && current && !list.some((s) => s.guildId === guildId)) {
      list.push({ guildId, name: current.name, iconUrl: current.iconUrl, canManage: mode === "manage", hubOpen: true })
    }
    if (mode === "manage") return [{ label: "Servers you manage", items: list.filter((s) => s.canManage) }]
    return [
      { label: "", items: [HOME] },
      { label: "Server Hubs", items: list.filter((s) => s.hubOpen) },
    ].filter((g) => g.items.length > 0)
  }, [servers, guildId, current, mode])

  const all = groups.flatMap((g) => g.items)
  const onHome = mode === "member" && !guildId
  const selected = onHome ? HOME : (all.find((s) => s.guildId === guildId) ?? null)

  const trigger = (
    <>
      {current ? (
        <GuildAvatar name={current.name} iconUrl={current.iconUrl} className="size-8" />
      ) : onHome ? (
        <span className="flex size-8 shrink-0 items-center justify-center border bg-background">
          <Icon icon={Home01Icon} className="size-4" />
        </span>
      ) : (
        <span className="flex size-8 shrink-0 items-center justify-center border bg-background">
          <Icon icon={ServerStack01Icon} className="size-4" />
        </span>
      )}
      <span className="flex min-w-0 flex-1 flex-col text-start leading-tight">
        <span className="truncate font-medium">
          {current?.name ?? (guildId ? "Loading…" : onHome ? "Home" : "Your servers")}
        </span>
        {isAuthenticated && (
          <span className="truncate text-xs text-muted-foreground">
            {current || onHome ? "Switch server" : "Pick a server"}
          </span>
        )}
      </span>
    </>
  )

  if (!isAuthenticated) {
    return (
      <SidebarMenuButton size="lg" render={<div />} className="pointer-events-none">
        {trigger}
      </SidebarMenuButton>
    )
  }

  return (
    <Combobox<Server>
      items={groups}
      value={selected}
      itemToStringLabel={(s) => s.name}
      isItemEqualToValue={(a, b) => a.guildId === b.guildId}
      onValueChange={(server) => {
        if (!server || server.guildId === (onHome ? HOME.guildId : guildId)) return
        if (server === HOME) router.push("/me")
        else router.push(mode === "manage" ? manageHref(server.guildId) : hubHref(server.guildId))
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
        aria-label={current ? `Switch server (current: ${current.name})` : "Switch server"}
      >
        {trigger}
        <Icon icon={UnfoldMoreIcon} className="ms-auto text-muted-foreground" />
      </ComboboxPrimitive.Trigger>
      <ComboboxContent className="min-w-72">
        {all.length > SEARCH_AFTER && <ComboboxInput showTrigger={false} placeholder="Find a server" />}
        <ComboboxEmpty>{all.length === 0 ? "No servers yet." : "No servers found."}</ComboboxEmpty>
        <ComboboxList>
          {(group: ServerGroup) => (
            <ComboboxGroup key={group.label} items={group.items}>
              {group.label && <ComboboxLabel>{group.label}</ComboboxLabel>}
              <ComboboxCollection>
                {(server: Server) => (
                  <ComboboxItem key={server.guildId} value={server}>
                    {server === HOME ? (
                      <span className="flex size-6 shrink-0 items-center justify-center border bg-background">
                        <Icon icon={Home01Icon} className="size-3.5" />
                      </span>
                    ) : (
                      <GuildAvatar name={server.name} iconUrl={server.iconUrl} className="size-6" />
                    )}
                    <span className="flex-1 truncate">{server.name}</span>
                    {server.favorite && <StarGlyph on className="size-3 text-muted-foreground" aria-label="Favorite" />}
                    {mode === "manage" && <HubLink guildId={server.guildId} name={server.name} />}
                  </ComboboxItem>
                )}
              </ComboboxCollection>
            </ComboboxGroup>
          )}
        </ComboboxList>
        {mode === "manage" && (
          <>
            <ComboboxSeparator className="mx-0 my-0" />
            <div className="flex flex-col p-1">
              <Link href="/servers" className={switcherFooterLink}>
                <Icon icon={ServerStack01Icon} />
                All servers
              </Link>
              <Link href="/servers#add-otto" className={switcherFooterLink}>
                <Icon icon={Add01Icon} />
                Add Otto to a server
              </Link>
            </div>
          </>
        )}
      </ComboboxContent>
    </Combobox>
  )
}

/**
 * "Hub ↗" on an Admin row: opens that server's Server Hub in a new tab
 * instead of its dashboard. Stops the click there so the row doesn't also
 * open the dashboard.
 */
function HubLink({ guildId, name }: { guildId: string; name: string }) {
  const newTab = true
  const stop = (e: React.SyntheticEvent) => e.stopPropagation()
  return (
    <Link
      href={hubHref(guildId)}
      target={newTab ? "_blank" : undefined}
      aria-label={`Open ${name}'s Server Hub${newTab ? " (opens in a new tab)" : ""}`}
      onClick={stop}
      onPointerDown={stop}
      onPointerUp={stop}
      onMouseDown={stop}
      onMouseUp={stop}
      className="flex items-center gap-0.5 px-1 text-xs text-muted-foreground hover:text-foreground hover:underline"
    >
      Hub
      <Icon icon={ArrowUpRight01Icon} className="size-3" />
    </Link>
  )
}
