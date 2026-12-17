import type * as React from "react"

import { BrandLink } from "@/components/app/brand-link"

/**
 * The top bar on pages outside the dashboard frame: the landing page, Your
 * servers, and the page Discord sends people back to. It has the dashboard
 * top bar's height and side padding, so the account menu (and the logo) stay
 * in the same spot as you move between pages.
 */
export function SiteHeader({ children }: { children?: React.ReactNode }) {
  return (
    <header className="flex h-14 shrink-0 items-center justify-between gap-2 border-b px-4">
      <BrandLink />
      {children && <nav className="flex items-center gap-2">{children}</nav>}
    </header>
  )
}
