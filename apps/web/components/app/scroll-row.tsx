"use client"

import * as React from "react"
import { cn } from "@/lib/utils"

// The fade width. The row's scroll padding (scroll-px-12) matches it.
const FADE = "3rem"

/**
 * A row that scrolls sideways when its content doesn't fit, with no scrollbar.
 * The edges fade where there's more to scroll to. Whenever `activeKey`
 * changes (a tap, or the page's scroll moving the highlight), the child marked
 * `data-active` or `aria-current` scrolls into view if it's under a fade or cut off.
 */
export function ScrollRow({
  activeKey,
  className,
  children,
}: {
  activeKey?: string
  className?: string
  children: React.ReactNode
}) {
  const scroller = React.useRef<HTMLDivElement>(null)
  const [more, setMore] = React.useState({ start: false, end: false })

  const measure = React.useCallback(() => {
    const el = scroller.current
    if (!el) return
    const start = el.scrollLeft > 1
    const end = el.scrollLeft + el.clientWidth < el.scrollWidth - 1
    setMore((m) => (m.start === start && m.end === end ? m : { start, end }))
  }, [])

  React.useEffect(() => {
    const el = scroller.current
    if (!el) return
    measure()
    const observer = new ResizeObserver(measure)
    observer.observe(el)
    for (const child of el.children) observer.observe(child)
    return () => observer.disconnect()
  }, [measure])

  React.useEffect(() => {
    const el = scroller.current
    const active = el?.querySelector<HTMLElement>("[data-active], [aria-current]")
    if (!el || !active) return
    // The row's scroll padding is the fade's width, so the child lands clear of the fade, and near either end
    // the row goes all the way there. Nothing moves when it's already in the clear.
    const row = el.getBoundingClientRect()
    if (row.top >= 0 && row.bottom <= window.innerHeight) {
      // On screen, so block "nearest" leaves the page where it is and only the row scrolls. "container" makes
      // that explicit where browsers support it.
      const options: ScrollIntoViewOptions & { container?: "all" | "nearest" } = {
        inline: "nearest",
        block: "nearest",
        container: "nearest",
        behavior: window.matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth",
      }
      active.scrollIntoView(options)
      return
    }
    // Off screen, scrollIntoView would scroll the page too. Measure on screen instead and scroll just the row.
    const pad = parseFloat(getComputedStyle(el).scrollPaddingInlineStart) || 0
    const item = active.getBoundingClientRect()
    if (item.left < row.left + pad) el.scrollBy({ left: item.left - row.left - pad })
    else if (item.right > row.right - pad) el.scrollBy({ left: item.right - row.right + pad })
  }, [activeKey])

  // A wide fade on each edge with more to scroll to, so a cut-off item reads as "there's more".
  const fade =
    more.start && more.end
      ? `linear-gradient(90deg, transparent, #000 ${FADE}, #000 calc(100% - ${FADE}), transparent)`
      : more.start
        ? `linear-gradient(90deg, transparent, #000 ${FADE})`
        : more.end
          ? `linear-gradient(90deg, #000 calc(100% - ${FADE}), transparent)`
          : undefined

  return (
    <div
      ref={scroller}
      onScroll={measure}
      // The scroll padding matches the fade, so a child scrolled into view isn't left under it.
      className={cn("scroll-px-12 [scrollbar-width:none] overflow-x-auto [&::-webkit-scrollbar]:hidden", className)}
      style={{ maskImage: fade, WebkitMaskImage: fade }}
    >
      {children}
    </div>
  )
}
