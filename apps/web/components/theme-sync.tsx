"use client"

import * as React from "react"
import { useMutation, useQuery } from "convex/react"
import { useTheme } from "next-themes"
import { api } from "@repo/backend/convex/_generated/api"
import { track } from "@/lib/analytics"

type Theme = "system" | "light" | "dark"

const isTheme = (value: string | undefined): value is Theme =>
  value === "system" || value === "light" || value === "dark"

/**
 * Keeps the theme in step with the signed-in account, so it follows people to
 * every device. Changes made here (the settings card, the D shortcut) are
 * saved, and a change saved on another device is applied. Signed out, or
 * before they've ever picked one, each device keeps its own.
 */
export function ThemeSync() {
  const account = useQuery(api.member.theme)
  const save = useMutation(api.member.setTheme).withOptimisticUpdate((store, { theme }) => {
    if (store.getQuery(api.member.theme, {})) store.setQuery(api.member.theme, {}, { theme })
  })
  const { theme, setTheme } = useTheme()
  // The theme the account and this device last agreed on.
  const synced = React.useRef<Theme | null>(null)

  React.useEffect(() => {
    if (!account || !isTheme(theme)) return
    const saved = account.theme
    if (synced.current === null) {
      // First look this visit: the account wins. Never picked: leave the device alone.
      synced.current = saved ?? theme
      if (saved && saved !== theme) setTheme(saved)
      return
    }
    if (saved && saved !== synced.current) {
      // Changed on another device.
      synced.current = saved
      if (saved !== theme) setTheme(saved)
      return
    }
    if (theme !== synced.current) {
      // Changed here.
      synced.current = theme
      void save({ theme })
      track("theme_changed", { theme })
    }
  }, [account, theme, setTheme, save])

  return null
}
