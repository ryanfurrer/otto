"use client"

import * as React from "react"

import { Badge } from "@/components/ui/badge"
import { cn } from "@/lib/utils"

export type Chip = {
  key: string
  /** What the chip says, for the "+N more" badge's tooltip and screen readers. */
  text: string
  node: React.ReactNode
}

/** A chip (`Badge`) is h-5 and the gap is gap-1.5, so this is as tall as `rows` rows of them. */
const rowsHeight = (rows: number) => `calc(${rows} * 1.25rem + ${rows - 1} * 0.375rem)`

/**
 * Chips that wrap onto at most `rows` rows. Any that don't fit are replaced by
 * a "+N more" badge, where N is how many are really hidden. It measures after
 * every render and again when the width changes, before the browser paints, so
 * there's no flash of a taller list. The full list stays available as the
 * badge's tooltip and to screen readers.
 *
 * Until the first measure all chips are drawn, but the box is clipped to
 * `rows` rows, so the page never shows more than that.
 */
export function ClampedChips({
  chips,
  rows = 2,
  className,
}: {
  chips: Chip[]
  rows?: number
  className?: string
}) {
  const ref = React.useRef<HTMLDivElement>(null)
  // `shown` is how many chips are drawn; null means all of them, to be measured.
  // It starts over whenever the chips change.
  const signature = chips.map((c) => c.key).join("\n")
  const [state, setState] = React.useState<{ signature: string; shown: number | null }>({ signature, shown: null })
  const shown = state.signature === signature ? state.shown : null
  const drawn = shown === null ? chips : chips.slice(0, shown)
  const hidden = chips.slice(drawn.length)

  React.useLayoutEffect(() => {
    const box = ref.current
    if (!box) return
    // Measuring the DOM and settling on a count before paint is what a layout effect is for.
    /* eslint-disable react-hooks/set-state-in-effect */
    const limit = box.getBoundingClientRect().bottom + 0.5
    const fits = (el: Element | null) => !!el && el.getBoundingClientRect().bottom <= limit
    if (shown === null) {
      let count = 0
      for (const el of box.querySelectorAll("[data-chip]")) {
        if (!fits(el)) break
        count += 1
      }
      if (count < chips.length) setState({ signature, shown: count })
    } else if (shown > 0 && !fits(box.querySelector("[data-more]"))) {
      // The badge wrapped onto a third row: give up a chip to make room for it.
      setState({ signature, shown: shown - 1 })
    }
    /* eslint-enable react-hooks/set-state-in-effect */
  }, [shown, signature, chips.length])

  // A new width means new wrapping: measure again from the full list.
  React.useEffect(() => {
    const box = ref.current
    if (!box) return
    let width = box.clientWidth
    const observer = new ResizeObserver(() => {
      if (box.clientWidth === width) return
      width = box.clientWidth
      setState({ signature, shown: null })
    })
    observer.observe(box)
    return () => observer.disconnect()
  }, [signature])

  const hiddenText = hidden.map((c) => c.text).join(", ")

  return (
    <div
      ref={ref}
      className={cn("flex flex-wrap gap-1.5 overflow-hidden", className)}
      style={{ maxHeight: rowsHeight(rows) }}
    >
      {drawn.map((chip) => (
        <React.Fragment key={chip.key}>{wrap(chip.node)}</React.Fragment>
      ))}
      {hidden.length > 0 && (
        <Badge variant="outline" className="font-normal" data-more title={hiddenText}>
          +{hidden.length} more
          <span className="sr-only">: {hiddenText}</span>
        </Badge>
      )}
    </div>
  )
}

/** Marks a chip so it can be measured, without an extra wrapper in the way of the flex layout. */
function wrap(node: React.ReactNode) {
  return React.isValidElement<{ "data-chip"?: boolean }>(node) ? React.cloneElement(node, { "data-chip": true }) : node
}
