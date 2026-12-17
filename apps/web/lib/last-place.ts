"use client"

import * as React from "react"
import { usePathname } from "next/navigation"

/**
 * Where you were last, for "Back to …" links on pages you visit in passing (like /servers) or areas off to
 * the side (like the staff area). Kept per tab, in session storage, so a new tab starts without one.
 */
export type Place = { href: string; label: string }

const KEY = "otto:last-place"

/** The places you were, newest first: the one you're in, then the one before it. */
function readPlaces(): Place[] {
  try {
    const raw = sessionStorage.getItem(KEY)
    const parsed: unknown = raw ? JSON.parse(raw) : []
    return Array.isArray(parsed) ? (parsed as Place[]) : []
  } catch {
    return []
  }
}

/**
 * Remembers this page as the last place you were, under `label` (skipped until it's known). Moving around
 * within one place updates it, so the place before it is kept.
 */
export function useRememberPlace(label: string | undefined) {
  const pathname = usePathname()
  React.useEffect(() => {
    if (!label) return
    const here: Place = { href: window.location.pathname + window.location.search, label }
    const [latest] = readPlaces()
    const places = latest && latest.label !== label ? [here, latest] : [here, ...readPlaces().slice(1)]
    try {
      sessionStorage.setItem(KEY, JSON.stringify(places))
    } catch {
      // Storage can be off (private windows, settings). Then there's just no back link.
    }
  }, [label, pathname])
}

/**
 * The last place you were, other than `except` (the place you're in, if it's remembered too). Read after
 * the first render so the server and client render the same.
 */
export function useLastPlace(except?: string): Place | null {
  const [place, setPlace] = React.useState<Place | null>(null)
  React.useEffect(() => {
    // Reading browser storage has to wait until after hydration.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setPlace(readPlaces().find((p) => p.label !== except) ?? null)
  }, [except])
  return place
}
