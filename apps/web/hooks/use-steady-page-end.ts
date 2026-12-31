import * as React from "react"

/**
 * At the end of a page, a part that shrinks would pull everything down under the finger. This keeps the page as long
 * as it was when `change` does, and gives the space back once it's scrolled out of view.
 * An insertion effect, because `useSmoothHeight` measures in a layout effect, and measuring the shorter page is
 * already enough for the browser to pull it down.
 */
export function useSteadyPageEnd(change: unknown) {
  const length = React.useRef(0)
  const pastBody = React.useRef(0)

  React.useLayoutEffect(() => {
    const page = document.documentElement
    const observer = new ResizeObserver(() => {
      length.current = page.scrollHeight
      if (!page.style.minHeight) pastBody.current = page.scrollHeight - document.body.offsetHeight
    })
    observer.observe(document.body)
    const giveBack = () => {
      const needed = document.body.offsetHeight + pastBody.current
      if (page.style.minHeight && window.scrollY + window.innerHeight <= needed) {
        page.style.minHeight = ""
      }
    }
    window.addEventListener("scroll", giveBack, { passive: true })
    return () => {
      observer.disconnect()
      window.removeEventListener("scroll", giveBack)
      page.style.minHeight = ""
    }
  }, [])

  React.useInsertionEffect(() => {
    if (length.current) document.documentElement.style.minHeight = `${length.current}px`
  }, [change])
}
