import * as React from "react"

/**
 * Keeps the page where it is when `content` is replaced by something shorter. Without it, someone
 * scrolled near the bottom gets pulled up, and the tab they just picked moves from under their finger.
 */
export function useHoldScroll(content: unknown) {
  const scrollY = React.useRef(0)

  React.useEffect(() => {
    const remember = () => {
      scrollY.current = window.scrollY
    }
    remember()
    window.addEventListener("scroll", remember, { passive: true })
    return () => window.removeEventListener("scroll", remember)
  }, [])

  React.useLayoutEffect(() => {
    const { style } = document.body
    style.minHeight = ""
    const needed = scrollY.current + window.innerHeight
    if (document.documentElement.scrollHeight >= needed) return
    style.minHeight = `${needed}px`
    window.scrollTo({ top: scrollY.current, behavior: "instant" })
    return () => {
      style.minHeight = ""
    }
  }, [content])
}
