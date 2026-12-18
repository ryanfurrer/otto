"use client"

import * as React from "react"
import { cn } from "@/lib/utils"

/** Room left beside the active child when the row scrolls to it. */
const EDGE = 24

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
    // Scroll only this row (scrollIntoView would also scroll the page), and only when the active child is cut
    // off. Measured on screen: offsetLeft can already include the row's scroll, so it mixes up the two.
    const row = el.getBoundingClientRect()
    const item = active.getBoundingClientRect()
    if (item.left >= row.left - 1 && item.right <= row.right + 1) return
    // Where the child sits in the row's content. Near either end, go all the way there, so the first child
    // isn't left half hidden.
    const start = item.left - row.left + el.scrollLeft
    const end = start + item.width
    const left =
      start < EDGE
        ? 0
        : end > el.scrollWidth - EDGE
          ? el.scrollWidth - el.clientWidth
          : item.left < row.left
            ? start - EDGE
            : end - el.clientWidth + EDGE
    el.scrollTo({ left, behavior: "smooth" })
  }, [activeKey])

  const fade =
    more.start && more.end
      ? "linear-gradient(90deg, transparent, #000 2rem, #000 calc(100% - 2rem), transparent)"
      : more.start
        ? "linear-gradient(90deg, transparent, #000 2rem)"
        : more.end
          ? "linear-gradient(90deg, #000 calc(100% - 2rem), transparent)"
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
