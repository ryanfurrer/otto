"use client"

import * as React from "react"
import { usePathname } from "next/navigation"
import { useConvexAuth } from "convex/react"
import { Notification03Icon, UserSettings01Icon } from "@hugeicons/core-free-icons"

import { AppShell, type NavGroup } from "@/components/app/app-shell"
import { useMode } from "@/components/app/mode"
import { AreaBrand, BackToLastPlace } from "@/components/app/side-area"
import { SignInCard } from "@/components/app/sign-in-card"
import { Spinner } from "@/components/ui/spinner"

const TITLE = "Account settings"
const PLACE = "your account settings"

const GROUPS: NavGroup[] = [
  {
    label: null,
    items: [
      { href: "/account", label: "Settings", icon: UserSettings01Icon },
      { href: "/account/notifications", label: "Notifications", icon: Notification03Icon },
    ],
  },
]

/**
 * Account settings: what follows you into every mode and every server. It sits off to the side of the
 * modes, like the Otto staff area: the account menu and the bottom of every other sidebar open it from
 * anywhere, this sidebar's bottom link goes back to where you were, and opening it doesn't change the mode
 * you land in next time.
 */
export default function AccountLayout({ children }: { children: React.ReactNode }) {
  const pathname = usePathname()
  const { isLoading, isAuthenticated } = useConvexAuth()
  const title = pathname.startsWith("/account/notifications") ? "Notifications" : TITLE

  if (isLoading || !isAuthenticated) {
    return (
      <SignedOut loading={isLoading}>
        <title>{TITLE}</title>
      </SignedOut>
    )
  }

  return (
    <AppShell
      mode="account"
      place={PLACE}
      switcher={<AreaBrand href="/account" label="Account" />}
      footer={<BackToLastPlace place={PLACE} />}
      groups={GROUPS}
      active={pathname}
      title={title}
    >
      <title>{title}</title>
      <div className="mx-auto flex w-full max-w-4xl flex-col gap-6">{children}</div>
    </AppShell>
  )
}

function SignedOut({ loading, children }: { loading: boolean; children: React.ReactNode }) {
  useMode("account")
  return (
    <div data-mode="member" className="flex min-h-svh items-center justify-center bg-background px-4">
      {children}
      {loading ? (
        <Spinner />
      ) : (
        <SignInCard
          title="Sign in to your account settings"
          description="Use your Discord account to change your timezone, reminders and appearance everywhere Otto is."
        />
      )}
    </div>
  )
}
