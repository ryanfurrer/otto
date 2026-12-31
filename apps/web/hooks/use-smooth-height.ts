import * as React from "react"

/**
 * Lets an element grow and shrink to fit when `change` does. Elements given the same `change` move as one, and a
 * change partway through carries on from the height on screen.
 */
export function useSmoothHeight<T extends HTMLElement>(change: unknown) {
  const ref = React.useRef<T>(null)
  const shown = React.useRef<number | null>(null)
  const running = React.useRef<Animation | null>(null)

  React.useLayoutEffect(() => {
    const element = ref.current
    if (!element) return
    const observer = new ResizeObserver(() => {
      shown.current = element.getBoundingClientRect().height
    })
    observer.observe(element)
    return () => observer.disconnect()
  }, [])

  React.useLayoutEffect(() => {
    const element = ref.current
    if (!element) return
    running.current?.cancel()
    const from = shown.current
    const to = element.getBoundingClientRect().height
    if (from === null || from === to || matchMedia("(prefers-reduced-motion: reduce)").matches) return
    running.current = element.animate([{ height: `${from}px` }, { height: `${to}px` }], {
      duration: 200,
      easing: "cubic-bezier(0, 0, 0.2, 1)",
    })
  }, [change])

  return ref
}
