"use client"

import * as React from "react"
import { useAction } from "convex/react"
import { api } from "@repo/backend/convex/_generated/api"
import type { FunctionReturnType } from "convex/server"

import { reportError } from "@/lib/analytics"

export type Resources = FunctionReturnType<typeof api.access.guildResources>

type GuildContextValue = {
  guildId: string
  isAdmin: boolean
  /** Channels, roles and emoji from Discord; null while loading. */
  resources: Resources | null
  reloadResources: () => void
  roleName: (id: string) => string
  channelName: (id: string) => string
}

const GuildContext = React.createContext<GuildContextValue | null>(null)

export function GuildProvider({
  guildId,
  isAdmin,
  children,
}: {
  guildId: string
  isAdmin: boolean
  children: React.ReactNode
}) {
  const fetchResources = useAction(api.access.guildResources)
  const [resources, setResources] = React.useState<Resources | null>(null)

  const reloadResources = React.useCallback(() => {
    fetchResources({ guildId })
      .then(setResources)
      .catch((e) => reportError("Couldn't load channels/roles", e))
  }, [fetchResources, guildId])

  React.useEffect(reloadResources, [reloadResources])

  const value = React.useMemo<GuildContextValue>(() => {
    const roles = new Map(resources?.roles.map((r) => [r.id, r.name]))
    const channels = new Map(resources?.allChannels.map((c) => [c.id, c.name]))
    return {
      guildId,
      isAdmin,
      resources,
      reloadResources,
      roleName: (id) => (id === guildId ? "@everyone" : `@${roles.get(id) ?? "unknown role"}`),
      channelName: (id) => `#${channels.get(id) ?? "unknown channel"}`,
    }
  }, [guildId, isAdmin, resources, reloadResources])

  return <GuildContext.Provider value={value}>{children}</GuildContext.Provider>
}

export function useGuild() {
  const value = React.useContext(GuildContext)
  if (!value) throw new Error("useGuild must be used inside a guild page")
  return value
}
