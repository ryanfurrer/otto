"use client"

import type * as React from "react"
import { usePathname, useRouter } from "next/navigation"

import { LineTabsRow } from "@/components/app/line-tabs"
import { PublicHeader } from "@/components/app/public-header"
import { Tabs } from "@/components/ui/tabs"
import { SITE } from "@/lib/site"

import { BRAND_PAGES, brandTabFor } from "./pages"

/**
 * Otto's brand guide, downloadable artwork and design system. Public, like the landing page, so anyone
 * making something for Otto (or writing about it) can find the logo and the rules.
 */
export default function BrandLayout({ children }: { children: React.ReactNode }) {
  const pathname = usePathname()
  const router = useRouter()
  const current = brandTabFor(pathname)

  return (
    <div className="flex min-h-svh flex-col">
      <PublicHeader />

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
          <LineTabsRow
            aria-label="Brand pages"
            value={current}
            tabs={BRAND_PAGES.map((page) => ({ value: page.href, label: page.label }))}
          />
        </Tabs>
      </div>

      <main className="mx-auto flex w-full max-w-5xl flex-1 flex-col gap-10 px-4 pt-10 pb-20 md:px-8">{children}</main>
    </div>
  )
}
