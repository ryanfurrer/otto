"use client"

import type * as React from "react"
import Link from "next/link"
import { usePathname, useRouter } from "next/navigation"
import { useConvexAuth, useQuery } from "convex/react"
import { api } from "@repo/backend/convex/_generated/api"

import { homeFor } from "@/components/app/mode"
import { SignInMenu } from "@/components/app/sign-in-menu"
import { SiteHeader } from "@/components/app/site-header"
import { UserMenu } from "@/components/app/user-menu"
import { Button } from "@/components/ui/button"
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs"
import { SITE } from "@/lib/site"

const PAGES = [
  { href: "/brand", label: "Brand guide" },
  { href: "/brand/assets", label: "Assets" },
  { href: "/brand/design-system", label: "Design system" },
] as const

/**
 * Otto's brand guide, downloadable artwork and design system. Public, like the landing page, so anyone
 * making something for Otto (or writing about it) can find the logo and the rules.
 */
export default function BrandLayout({ children }: { children: React.ReactNode }) {
  const pathname = usePathname()
  const router = useRouter()
  const { isAuthenticated } = useConvexAuth()
  const me = useQuery(api.users.me, isAuthenticated ? {} : "skip")
  // A page under a tab (like /brand/design-system/list-rows) keeps that tab picked.
  const current =
    PAGES.findLast((page) => pathname === page.href || pathname.startsWith(`${page.href}/`))?.href ?? PAGES[0].href

  return (
    <div className="flex min-h-svh flex-col">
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

      <div className="mx-auto flex w-full max-w-5xl flex-col gap-6 px-4 pt-10 md:px-8 md:pt-14">
        <div className="flex flex-col gap-4">
          <h1 className="trim-y text-3xl font-semibold tracking-tight">{SITE.name} brand</h1>
          <p className="max-w-prose text-pretty text-muted-foreground">
            How {SITE.name} looks and sounds, the artwork to download, and the parts the dashboard is built from.
          </p>
        </div>
        {/* Same line tabs as the leaderboard's tracker tabs. They change the page, so they push a new URL. */}
        <Tabs
          value={current}
          onValueChange={(value) => {
            if (value !== pathname) router.push(value as string)
          }}
          className="border-b"
        >
          <div className="pb-[5px]">
            <TabsList variant="line" aria-label="Brand pages" className="gap-4 px-0">
              {PAGES.map((page) => (
                <TabsTrigger key={page.href} value={page.href} className="flex-none border-x-0 px-0">
                  {page.label}
                </TabsTrigger>
              ))}
            </TabsList>
          </div>
        </Tabs>
      </div>

      <main className="mx-auto flex w-full max-w-5xl flex-1 flex-col gap-10 px-4 pt-10 pb-20 md:px-8">{children}</main>
    </div>
  )
}
