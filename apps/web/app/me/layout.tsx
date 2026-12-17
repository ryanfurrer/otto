"use client"

import * as React from "react"
import { usePathname } from "next/navigation"
import { useConvexAuth } from "convex/react"

import { AppShell } from "@/components/app/app-shell"
import { memberGroups } from "@/components/app/member-nav"
import { useMode } from "@/components/app/mode"
import { ServerSwitcher } from "@/components/app/server-switcher"
import { SignInCard } from "@/components/app/sign-in-card"
import { Spinner } from "@/components/ui/spinner"

const TITLES: Record<string, string> = {
  "/me": "Home",
  "/me/saved": "Saved",
  "/me/settings": "Settings",
}

/** The member area: your own pages, across every server. Member mode (neutral grays). */
export default function MemberLayout({ children }: { children: React.ReactNode }) {
  const pathname = usePathname()
  const { isLoading, isAuthenticated } = useConvexAuth()
  const title = TITLES[pathname] ?? "Home"

  if (isLoading || !isAuthenticated) {
    return (
      <SignedOut loading={isLoading}>
        <title>{title}</title>
      </SignedOut>
    )
  }

  return (
    <AppShell
      mode="member"
      place={title === "Home" ? "your home" : title === "Saved" ? "your saved board" : "your settings"}
      switcher={<ServerSwitcher mode="member" />}
      groups={memberGroups({ signedIn: true })}
      active={pathname}
      title={title}
    >
      <title>{title}</title>
      <div className="mx-auto flex w-full max-w-3xl flex-col gap-6">{children}</div>
    </AppShell>
  )
}

function SignedOut({ loading, children }: { loading: boolean; children: React.ReactNode }) {
  useMode("member")
  return (
    <div data-mode="member" className="flex min-h-svh items-center justify-center bg-background px-4">
      {children}
      {loading ? (
        <Spinner />
      ) : (
        <SignInCard
          title="Sign in to your member area"
          description="Use your Discord account to see your ranks and saved messages across every server with Otto."
        />
      )}
    </div>
  )
}
