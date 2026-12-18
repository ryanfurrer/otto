"use client"

import * as React from "react"
import { cn } from "@/lib/utils"

const FADE = "3rem"
const FADE_PX = 48

/**
 * A row that scrolls sideways when its content doesn't fit, with no scrollbar.
 * The edges fade where there's more to scroll to. Whenever `activeKey`
 * changes, the child marked `data-active` or `aria-current` scrolls into view.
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
    // Scroll only this row; scrollIntoView would also scroll the page. Clear the fade, so the picked item
    // isn't faded out at the edge.
    const behavior = window.matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth"
    const left = active.offsetLeft - el.offsetLeft
    if (left < el.scrollLeft) el.scrollTo({ left: left - FADE_PX, behavior })
    else if (left + active.offsetWidth > el.scrollLeft + el.clientWidth)
      el.scrollTo({ left: left + active.offsetWidth - el.clientWidth + FADE_PX, behavior })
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
      className={cn("[scrollbar-width:none] overflow-x-auto [&::-webkit-scrollbar]:hidden", className)}
      style={{ maskImage: fade, WebkitMaskImage: fade }}
    >
      {children}
    </div>
  )
}
