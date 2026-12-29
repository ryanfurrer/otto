"use client"

import * as React from "react"
import { useConvexAuth, useMutation } from "convex/react"
import { api } from "@repo/backend/convex/_generated/api"

import { toast } from "@/components/ui/toast"

/**
 * The dashboard's two modes. "manage" is a server's manage pages (admin mode,
 * today's colors). "member" is the member area and Server Hubs (Tailwind's
 * neutral grays, see globals.css). It's one Discord sign-in either way; the
 * mode is remembered on the account so people land where they left off.
 */
export type Mode = "manage" | "member"

/** The small tag next to the page title. */
/**
 * Where a page sits: one of the two modes, or an area off to the side of them that anyone can open from
 * the account menu (the Otto staff area, Account settings). Side areas use the member grays and aren't
 * remembered as a mode.
 */
export type Area = Mode | "staff" | "account"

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
 * Put the page in a mode (or an area off to the side, like the Otto staff area): sets the colors (on <html>, so menus and dialogs
 * that open over the page match) and remembers it on the account.
 */
export function useMode(mode: Area) {
  const { isAuthenticated } = useConvexAuth()
  const setMode = useMutation(api.member.setMode)

  React.useLayoutEffect(() => {
    const root = document.documentElement
    // The side areas use the member grays too.
    if (mode !== "manage") root.dataset.mode = "member"
    else delete root.dataset.mode
    return () => {
      delete root.dataset.mode
    }
  }, [mode])

  // The side areas aren't modes people land in, so they aren't remembered.
  React.useEffect(() => {
    if (isAuthenticated && (mode === "manage" || mode === "member")) setMode({ mode }).catch(() => {})
  }, [isAuthenticated, mode, setMode])

  useDeviceTimezone(isAuthenticated)
}

const TIMEZONE_CHECKED = "otto:timezone-checked"

/**
 * The first time someone uses the dashboard, fill in their timezone from this device,
 * so reminders like "at 3pm" don't use each server's timezone. Asked once per browser
 * session; the backend does nothing once they've set one.
 */
function useDeviceTimezone(isAuthenticated: boolean) {
  const adopt = useMutation(api.member.adoptDeviceTimezone)

  React.useEffect(() => {
    if (!isAuthenticated || sessionStorage.getItem(TIMEZONE_CHECKED)) return
    sessionStorage.setItem(TIMEZONE_CHECKED, "1")
    const timezone = Intl.DateTimeFormat().resolvedOptions().timeZone
    if (!timezone) return
    adopt({ timezone })
      .then((set) => {
        if (set) {
          toast.add({
            title: `Your timezone is ${set}`,
            description: "Otto set it from this device, for reminders. You can change it in Account settings.",
          })
        }
      })
      .catch(() => {})
  }, [isAuthenticated, adopt])
}
