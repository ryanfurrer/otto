"use client"

import * as React from "react"
import { ConvexReactClient } from "convex/react"
import { ConvexAuthProvider } from "@convex-dev/auth/react"
import { api } from "@repo/backend/convex/_generated/api"

import { Analytics } from "@/components/analytics"
import { SubmitShortcut } from "@/components/submit-shortcut"
import { ThemeProvider } from "@/components/theme-provider"
import { ThemeSync } from "@/components/theme-sync"
import { Toaster } from "@/components/ui/toast"
import { TooltipProvider } from "@/components/ui/tooltip"
import { ANALYTICS_ENABLED } from "@/lib/analytics"

const convexUrl = process.env.NEXT_PUBLIC_CONVEX_URL
if (!convexUrl) {
  throw new Error("Set NEXT_PUBLIC_CONVEX_URL in apps/web/.env.local")
}
const convex = new ConvexReactClient(convexUrl)

export function Providers({ children }: { children: React.ReactNode }) {
  return (
    <ConvexAuthProvider
      client={convex}
      api={{
        refreshSession: api.auth.refreshSession,
        signOut: api.auth.signOut,
        isAuthenticated: api.auth.isAuthenticated,
      }}
    >
      <ThemeProvider>
        <ThemeSync />
        <TooltipProvider>
          <Toaster>{children}</Toaster>
          <SubmitShortcut />
          {ANALYTICS_ENABLED && <Analytics />}
        </TooltipProvider>
      </ThemeProvider>
    </ConvexAuthProvider>
  )
}
