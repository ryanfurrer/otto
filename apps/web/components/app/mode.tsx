"use client"

import * as React from "react"
import { useConvexAuth, useMutation } from "convex/react"
import { api } from "@repo/backend/convex/_generated/api"

/**
 * The dashboard's two modes. "manage" is a server's manage pages (admin mode,
 * today's colors). "member" is the member area and Server Hubs (Tailwind's
 * neutral grays, see globals.css). It's one Discord sign-in either way; the
 * mode is remembered on the account so people land where they left off.
 */
export type Mode = "manage" | "member"

/** The small tag next to the page title. */
export const MODE_LABEL: Record<Mode, string> = { manage: "Admin", member: "Member" }

/**
 * Where each mode starts. /manage forwards to the server they last managed
 * (or the list of servers when there isn't one), like /me for members.
 */
export const MODE_HOME: Record<Mode, string> = { manage: "/manage", member: "/me" }

/** Where a signed-in person lands: the mode they last used, or managing by default. */
export function homeFor(mode: Mode | null | undefined) {
  return MODE_HOME[mode ?? "manage"]
}

/**
 * Put the page in a mode (or the Otto staff area): sets the colors (on <html>, so menus and dialogs
 * that open over the page match) and remembers it on the account.
 */
export function useMode(mode: Mode | "staff") {
  const { isAuthenticated } = useConvexAuth()
  const setMode = useMutation(api.member.setMode)

  React.useLayoutEffect(() => {
    const root = document.documentElement
    if (mode === "member") root.dataset.mode = "member"
    else delete root.dataset.mode
    if (mode === "staff") root.dataset.staff = ""
    else delete root.dataset.staff
    return () => {
      delete root.dataset.mode
      delete root.dataset.staff
    }
  }, [mode])

  // The staff area isn't a mode people land in, so it isn't remembered.
  React.useEffect(() => {
    if (isAuthenticated && mode !== "staff") setMode({ mode }).catch(() => {})
  }, [isAuthenticated, mode, setMode])
}
