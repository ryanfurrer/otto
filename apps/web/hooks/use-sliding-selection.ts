import * as React from "react"

const SELECTED = "[data-active], [data-checked]"
const SLIDE: KeyframeAnimationOptions = {
  duration: 200,
  easing: "cubic-bezier(0.23, 1, 0.32, 1)",
  pseudoElement: "::before",
}
const PAGE_CHANGE_MS = 1000

type Box = { left: number; top: number; width: number; height: number }

const leftBehind = new Map<string, { box: Box; at: number }>()

function boxIn(track: HTMLElement, item: HTMLElement): Box {
  const outer = track.getBoundingClientRect()
  const inner = item.getBoundingClientRect()
  return { left: inner.left - outer.left, top: inner.top - outer.top, width: inner.width, height: inner.height }
}

function markerIn(track: HTMLElement, item: HTMLElement): Box {
  const box = boxIn(track, item)
  const { a: scaleX, d: scaleY, e: x, f: y } = new DOMMatrixReadOnly(getComputedStyle(item, "::before").transform)
  return { left: box.left + x, top: box.top + y, width: box.width * scaleX, height: box.height * scaleY }
}

function slideFrom(start: Box, track: HTMLElement, item: HTMLElement) {
  const end = boxIn(track, item)
  if (!start.width || !end.width || window.matchMedia("(prefers-reduced-motion: reduce)").matches) return null
  const move = `translate(${start.left - end.left}px, ${start.top - end.top}px)`
  const stretch = `scale(${start.width / end.width}, ${start.height / end.height})`
  return item.animate([{ transform: `${move} ${stretch}` }, { transform: "none" }], SLIDE)
}

/**
 * Slides the picked item's `::before` marker over from the item picked before it. Put the ref on the element
 * that holds the items, and `SELECTION_MARKER` on each item. `acrossPages` names a control that's rebuilt when
 * picking an item opens another page, so the new one starts from where the old one was.
 */
export function useSlidingSelection<T extends HTMLElement>(acrossPages?: string) {
  const trackRef = React.useRef<T>(null)

  React.useEffect(() => {
    const track = trackRef.current
    if (!track) return
    let picked: HTMLElement | null = null
    let sliding: Animation | null = null

    const pick = (item: HTMLElement | null, start: Box | null) => {
      sliding?.cancel()
      sliding = item && start ? slideFrom(start, track, item) : null
      picked = item
    }
    const observer = new MutationObserver(() => {
      const next = track.querySelector<HTMLElement>(SELECTED)
      if (next === picked) return
      pick(next, picked && track.contains(picked) ? markerIn(track, picked) : null)
    })
    const firstFrame = requestAnimationFrame((now) => {
      const before = acrossPages ? leftBehind.get(acrossPages) : undefined
      const first = track.querySelector<HTMLElement>(SELECTED)
      pick(first, before && now - before.at < PAGE_CHANGE_MS ? before.box : null)
      observer.observe(track, { attributeFilter: ["data-active", "data-checked"], childList: true, subtree: true })
    })
    return () => {
      cancelAnimationFrame(firstFrame)
      observer.disconnect()
    }
  }, [acrossPages])

  React.useLayoutEffect(() => {
    const track = trackRef.current
    if (!track || !acrossPages) return
    return () => {
      const item = track.querySelector<HTMLElement>(SELECTED)
      if (item) leftBehind.set(acrossPages, { box: markerIn(track, item), at: performance.now() })
    }
  }, [acrossPages])

  return trackRef
}
