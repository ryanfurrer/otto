"use client"

import * as React from "react"
import { useRouter } from "next/navigation"
import { useConvexAuth, useQuery } from "convex/react"
import { api } from "@repo/backend/convex/_generated/api"

import { MODE_HOME, MODE_LABEL, type Mode } from "@/components/app/mode"
import { hubHref, manageHref } from "@/components/app/server-switcher"
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group"

const MODES: Mode[] = ["manage", "member"]

/**
 * Admin / Member tabs at the top of the sidebar, right above the server
 * switcher. Switching keeps you on the same server when it can: from a
 * server's admin pages, Member opens its Server Hub; from a Server Hub, Admin
 * opens that server's overview if you manage it. Otherwise each mode's home.
 */
export function ModeTabs({ mode, guildId }: { mode: Mode | null; guildId?: string }) {
  const router = useRouter()
  const { isAuthenticated } = useConvexAuth()
  const servers = useQuery(api.access.myServers, isAuthenticated ? {} : "skip")

  if (!isAuthenticated) return null

  const target = (next: Mode) => {
    const server = guildId ? servers?.find((s) => s.guildId === guildId) : undefined
    if (next === "manage" && server?.canManage) return manageHref(server.guildId)
    if (next === "member" && server?.hubOpen) return hubHref(server.guildId)
    return MODE_HOME[next]
  }

  return (
    <ToggleGroup
      variant="outline"
      size="sm"
      className="w-full"
      aria-label="Mode"
      value={mode ? [mode] : []}
      onValueChange={(value) => {
        const next = value[0] as Mode | undefined
        if (next && next !== mode) router.push(target(next))
      }}
    >
      {MODES.map((m) => (
        <ToggleGroupItem key={m} value={m} className="flex-1">
          {MODE_LABEL[m]}
        </ToggleGroupItem>
      ))}
    </ToggleGroup>
  )
}
