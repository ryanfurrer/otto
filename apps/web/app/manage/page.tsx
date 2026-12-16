"use client"

import * as React from "react"
import { useRouter } from "next/navigation"
import { useAction, useConvexAuth, useQuery } from "convex/react"
import { api } from "@repo/backend/convex/_generated/api"

import { Spinner } from "@/components/ui/spinner"

/**
 * Admin mode's front door. It opens the server they last managed, or the
 * first one they manage, so admins land in a server like members land on
 * their home. With nothing to manage it shows the list of servers instead,
 * which explains how to add Otto.
 */
export default function ManagePage() {
  const router = useRouter()
  const { isLoading, isAuthenticated } = useConvexAuth()
  const home = useQuery(api.access.manageHome, isAuthenticated ? {} : "skip")
  const myGuilds = useAction(api.access.myGuilds)
  const asked = React.useRef(false)

  React.useEffect(() => {
    if (isLoading) return
    if (!isAuthenticated) return router.replace("/servers")
    if (home === undefined) return
    if (home?.guildId) return router.replace(`/g/${home.guildId}`)
    // No servers on file yet (a first sign-in): ask Discord, then open the first one they manage.
    if (home && !home.checked && !asked.current) {
      asked.current = true
      myGuilds({})
        .then((guilds) => {
          const first = guilds
            .filter((g) => g.canManage)
            .sort((a, b) => a.name.localeCompare(b.name))[0]
          router.replace(first ? `/g/${first.guildId}` : "/servers")
        })
        .catch(() => router.replace("/servers"))
      return
    }
    if (!asked.current) router.replace("/servers")
  }, [isLoading, isAuthenticated, home, myGuilds, router])

  return (
    <div className="flex min-h-svh items-center justify-center">
      <title>Opening your server</title>
      <Spinner />
    </div>
  )
}
