"use client"

import * as React from "react"
import { useRouter } from "next/navigation"
import { useConvexAuth, useQuery } from "convex/react"
import { api } from "@repo/backend/convex/_generated/api"

import { MODE_HOME, MODE_LABEL, type Mode } from "@/components/app/mode"
import { hubHref, manageHref } from "@/components/app/server-switcher"
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs"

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
    <Tabs
      value={mode}
      onValueChange={(value) => {
        const next = value as Mode
        if (next !== mode) router.push(target(next))
      }}
    >
      <TabsList aria-label="Mode" slideAcrossPages="mode" className="w-full">
        {MODES.map((m) => (
          <TabsTrigger key={m} value={m}>
            {MODE_LABEL[m]}
          </TabsTrigger>
        ))}
      </TabsList>
    </Tabs>
  )
}
