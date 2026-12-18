import * as React from "react"

/** Moves smaller than this don't count, so a shaky thumb doesn't flicker the bar. */
const THRESHOLD = 8

/**
 * Whether a bar should get out of the way because the page is scrolling down. It comes back on a scroll up,
 * and always within `top` pixels of the top of the page. Always false when `enabled` is false. `reveal`
 * brings it back, like when something in it gets focus.
 */
export function useHideOnScroll(enabled: boolean, top: number) {
  const [hidden, setHidden] = React.useState(false)
  const state = React.useRef({ hidden: false, turn: 0 })

  const reveal = React.useCallback(() => {
    state.current.hidden = false
    setHidden(false)
  }, [])

  React.useEffect(() => {
    if (!enabled) return
    const s = state.current
    let frame = 0
    const update = () => {
      frame = 0
      const page = document.scrollingElement ?? document.documentElement
      // Clamp, so the bounce past either end on phones doesn't count as a turn.
      const y = Math.min(Math.max(window.scrollY, 0), page.scrollHeight - page.clientHeight)
      let next = s.hidden
      if (y <= top) next = false
      else if (!s.hidden && y - s.turn > THRESHOLD) next = true
      else if (s.hidden && s.turn - y > THRESHOLD) next = false
      // The threshold counts from where the page last turned: the lowest point while shown, the highest while hidden.
      s.turn = next !== s.hidden ? y : s.hidden ? Math.max(s.turn, y) : Math.min(s.turn, y)
      if (next !== s.hidden) {
        s.hidden = next
        setHidden(next)
      }
    }
    const onScroll = () => {
      if (!frame) frame = requestAnimationFrame(update)
    }
    s.turn = window.scrollY
    window.addEventListener("scroll", onScroll, { passive: true })
    return () => {
      cancelAnimationFrame(frame)
      window.removeEventListener("scroll", onScroll)
      // Shown again whenever it's turned off, like on a wider window.
      s.hidden = false
      setHidden(false)
    }
  }, [enabled, top])

  return [enabled && hidden, reveal] as const
}
