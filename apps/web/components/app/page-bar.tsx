"use client"

import * as React from "react"
import { createPortal } from "react-dom"

import { useHideOnScroll } from "@/hooks/use-hide-on-scroll"
import { useIsMobile } from "@/hooks/use-mobile"
import { cn } from "@/lib/utils"

/** The element a `PageBar` renders into: the slot under a page's top bar. */
export const PageBarSlot = React.createContext<HTMLElement | null>(null)

/**
 * A full-width bar under the top bar, like a page's section tabs. It sticks
 * with the top bar as the page scrolls. Give it its own side padding
 * (`px-4 md:px-6`, the same as the page's) and a bottom border.
 */
export function PageBar({ children }: { children: React.ReactNode }) {
  const slot = React.useContext(PageBarSlot)
  return slot ? createPortal(children, slot) : null
}

/** The height of the top bar. On phones it slides away this far while you scroll down. */
export const TOP_BAR_HEIGHT = 56

/**
 * A sticky top bar with a slot under it for the page's `PageBar`, for pages outside the dashboard
 * frame (the dashboard's own `AppShell` does the same). `header` is the top bar, `children` the page.
 * On phones the whole block slides up while you scroll down and comes back when you scroll up, so the
 * tabs move to the top of the window.
 */
export function PageBarFrame({ header, children }: { header: React.ReactNode; children: React.ReactNode }) {
  const [slot, setSlot] = React.useState<HTMLDivElement | null>(null)
  const isMobile = useIsMobile()
  const [hidden, reveal] = useHideOnScroll(isMobile, TOP_BAR_HEIGHT)
  return (
    <PageBarSlot.Provider value={slot}>
      <div
        onFocus={reveal}
        className={cn(
          "sticky top-0 z-20 bg-background transition-transform duration-200 ease-out motion-reduce:transition-none",
          hidden && "max-md:-translate-y-14"
        )}
      >
        {header}
        <div ref={setSlot} />
      </div>
      {children}
    </PageBarSlot.Provider>
  )
}
