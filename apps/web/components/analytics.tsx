"use client"

import * as React from "react"
import { usePathname } from "next/navigation"

import { trackPageview } from "@/lib/analytics"

/**
 * Sends a pageview when the route changes. Providers renders this only when
 * analytics is on. Nobody is identified: PostHog runs cookieless.
 */
export function Analytics() {
  const pathname = usePathname()

  React.useEffect(() => {
    if (pathname) trackPageview(pathname)
  }, [pathname])

  return null
}
