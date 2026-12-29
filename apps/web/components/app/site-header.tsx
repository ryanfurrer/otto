import type * as React from "react"

import { BrandLink } from "@/components/app/brand-link"
import { cn } from "@/lib/utils"

/**
 * The top bar on pages outside the dashboard frame: the landing page, Your
 * servers, and the page Discord sends people back to. It has the dashboard
 * top bar's height and side padding, so the account menu (and the logo) stay
 * in the same spot as you move between pages.
 */
export function SiteHeader({ children, className }: { children?: React.ReactNode; className?: string }) {
  return (
    <header className={cn("flex h-14 shrink-0 items-center justify-between gap-2 border-b px-4", className)}>
      <BrandLink />
      {children && <nav className="flex items-center gap-2">{children}</nav>}
    </header>
  )
}
