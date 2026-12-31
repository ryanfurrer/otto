import * as React from "react"

const GAP = 16

function scrollerOf(element: HTMLElement) {
  for (let parent = element.parentElement; parent; parent = parent.parentElement) {
    const { overflowY } = getComputedStyle(parent)
    if (overflowY === "auto" || overflowY === "scroll") return parent
  }
  return null
}

/** The part of the screen `element` can show in, without a dialog's sticky buttons or a page's sticky top bar. */
function visibleEdges(element: HTMLElement, scroller: HTMLElement | null) {
  if (!scroller) {
    return {
      top: parseFloat(getComputedStyle(element).scrollMarginTop) || 0,
      bottom: window.innerHeight - (parseFloat(getComputedStyle(element).scrollMarginBottom) || 0),
    }
  }
  const { top, bottom } = scroller.getBoundingClientRect()
  const footer = scroller.querySelector("[data-slot=dialog-footer]")
  return { top, bottom: footer ? Math.min(bottom, footer.getBoundingClientRect().top) : bottom }
}

/**
 * Scrolls along as a part of the page opens, so what appeared can be seen. `row` is what was tapped and what it
 * opened: its top never scrolls out of view. The returned ref goes on the part that grows.
 */
export function useRevealGrowth(row: React.RefObject<HTMLElement | null>) {
  return React.useCallback(
    (panel: HTMLElement | null) => {
      if (!panel) return
      let height = panel.offsetHeight
      const observer = new ResizeObserver(() => {
        const grew = panel.offsetHeight > height
        height = panel.offsetHeight
        if (!grew || !row.current) return
        const scroller = scrollerOf(row.current)
        const edges = visibleEdges(row.current, scroller)
        const below = panel.getBoundingClientRect().bottom + GAP - edges.bottom
        const room = row.current.getBoundingClientRect().top - GAP - edges.top
        const distance = Math.min(below, room)
        if (distance > 0) (scroller ?? window).scrollBy({ top: distance, behavior: "instant" })
      })
      observer.observe(panel)
      return () => observer.disconnect()
    },
    [row]
  )
}
