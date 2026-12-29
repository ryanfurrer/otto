"use client"

import Link from "next/link"
import { useConvexAuth, useQuery } from "convex/react"
import { api } from "@repo/backend/convex/_generated/api"

import { homeFor } from "@/components/app/mode"
import { SignInMenu } from "@/components/app/sign-in-menu"
import { SiteHeader } from "@/components/app/site-header"
import { UserMenu } from "@/components/app/user-menu"
import { Button } from "@/components/ui/button"

/**
 * The top bar on public pages that aren't the home page (the brand pages, Terms and
 * Privacy): the logo, then sign-in, or the dashboard and the account menu once signed in.
 */
export function PublicHeader() {
  const { isAuthenticated } = useConvexAuth()
  const me = useQuery(api.users.me, isAuthenticated ? {} : "skip")

  return (
    <SiteHeader>
      {isAuthenticated ? (
        <>
          <Button variant="ghost" render={<Link href={homeFor(me?.mode)} />}>
            Dashboard
          </Button>
          <UserMenu />
        </>
      ) : (
        <SignInMenu />
      )}
    </SiteHeader>
  )
}
