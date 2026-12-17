"use client"

import * as React from "react"
import { usePathname, useRouter, useSearchParams } from "next/navigation"

/** The query param that asks a page to open its "New …" dialog, like `/g/123/trackers?new`. */
export const NEW_PARAM = "new"

/** A link to a page that opens its "New …" dialog when it loads. */
export function newHref(path: string) {
  return `${path}?${NEW_PARAM}`
}

/**
 * Open state for a page's "New …" dialog that also opens when the page is
 * loaded with `?new` (the command palette links there). The param is removed
 * right away, so a refresh or the back button doesn't open it again.
 */
export function useNewFromUrl() {
  const params = useSearchParams()
  const pathname = usePathname()
  const router = useRouter()
  const [open, setOpen] = React.useState(false)
  const asked = params.has(NEW_PARAM)

  // Open once per request, during render (the param stays until the replace lands).
  const [seen, setSeen] = React.useState(false)
  if (asked !== seen) {
    setSeen(asked)
    if (asked) setOpen(true)
  }

  React.useEffect(() => {
    if (asked) router.replace(pathname, { scroll: false })
  }, [asked, pathname, router])

  return [open, setOpen] as const
}
