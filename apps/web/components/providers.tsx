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

// Demo mode (screenshots and design review) swaps in a client that answers from fixtures.
// It is off unless NEXT_PUBLIC_DEMO_MODE=1, and refused in production. See lib/demo/guard.ts.
// `require` inside the check, so the bundler can drop the whole demo module when the flag is off.
const demo =
  process.env.NEXT_PUBLIC_DEMO_MODE === "1"
    ? // eslint-disable-next-line @typescript-eslint/no-require-imports
      (require("@/lib/demo/client") as typeof import("@/lib/demo/client")).createDemoBackend()
    : null

function createConvexClient() {
  const convexUrl = process.env.NEXT_PUBLIC_CONVEX_URL
  if (!convexUrl) {
    throw new Error("Set NEXT_PUBLIC_CONVEX_URL in apps/web/.env.local")
  }
  return new ConvexReactClient(convexUrl)
}

const convex = demo?.client ?? createConvexClient()

export function Providers({ children }: { children: React.ReactNode }) {
  return (
    <ConvexAuthProvider
      client={convex}
      storage={demo?.storage}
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
