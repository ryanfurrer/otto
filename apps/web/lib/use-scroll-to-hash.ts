import * as React from "react"

/**
 * Scrolls to the element the URL's #hash names once `ready` turns true. A page that shows a skeleton
 * while its data loads has no element to scroll to when it opens, so a link like `settings#ai-answers`
 * would land at the top without this.
 */
export function useScrollToHash(ready: boolean) {
  React.useEffect(() => {
    if (!ready) return
    const id = decodeURIComponent(window.location.hash.slice(1))
    if (id) document.getElementById(id)?.scrollIntoView()
  }, [ready])
}
