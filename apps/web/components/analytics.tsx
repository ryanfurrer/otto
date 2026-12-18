"use client"

import * as React from "react"
import { usePathname } from "next/navigation"
import { useQuery } from "convex/react"
import { api } from "@repo/backend/convex/_generated/api"

import { forgetIdentity, identify, trackPageview } from "@/lib/analytics"

/**
 * Sends a pageview when the route changes, and ties the browser to the
 * signed-in person (by Otto user id) or forgets them on sign-out. Providers
 * renders this only when analytics is on.
 */
export function Analytics() {
  const pathname = usePathname()
  const me = useQuery(api.users.me)

  React.useEffect(() => {
    if (pathname) trackPageview(pathname)
  }, [pathname])

  const userId = me?.id
  React.useEffect(() => {
    if (me === undefined) return
    if (userId) identify(userId)
    else forgetIdentity()
  }, [me, userId])

  return null
}
