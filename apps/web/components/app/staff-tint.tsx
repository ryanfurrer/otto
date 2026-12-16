"use client"

import * as React from "react"
import { Icon } from "@/components/ui/icon"
import { PaintBoardIcon } from "@hugeicons/core-free-icons"

import { Button } from "@/components/ui/button"
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuLabel,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu"

/**
 * TEMPORARY: the staff area's color isn't picked yet, so staff pages have a
 * picker to try each one live. Remove this file (and the picker in the staff
 * layout) once one is chosen, and set it in globals.css.
 */
const TINTS = [
  { key: "teal", label: "Teal", h: 190, c: 1 },
  { key: "indigo", label: "Indigo", h: 275, c: 1 },
  { key: "blue", label: "Blue", h: 245, c: 1 },
  { key: "emerald", label: "Emerald", h: 160, c: 1 },
  { key: "rose", label: "Rose", h: 10, c: 1 },
  { key: "amber", label: "Amber", h: 75, c: 1.1 },
  { key: "slate", label: "Slate", h: 255, c: 0.35 },
] as const

type TintKey = (typeof TINTS)[number]["key"]
const STORAGE_KEY = "otto-staff-tint"

function apply(key: TintKey) {
  const tint = TINTS.find((t) => t.key === key) ?? TINTS[0]
  const root = document.documentElement
  root.style.setProperty("--staff-h", String(tint.h))
  root.style.setProperty("--staff-c", String(tint.c))
}

/** Puts the saved tint on the page while a staff page is open. */
export function useStaffTint() {
  const [tint, setTint] = React.useState<TintKey>("teal")

  React.useLayoutEffect(() => {
    const saved = localStorage.getItem(STORAGE_KEY) as TintKey | null
    if (saved && TINTS.some((t) => t.key === saved)) setTint(saved)
  }, [])

  React.useLayoutEffect(() => {
    apply(tint)
    return () => {
      document.documentElement.style.removeProperty("--staff-h")
      document.documentElement.style.removeProperty("--staff-c")
    }
  }, [tint])

  const choose = React.useCallback((key: TintKey) => {
    localStorage.setItem(STORAGE_KEY, key)
    setTint(key)
  }, [])

  return [tint, choose] as const
}

export function StaffTintPicker({ tint, onChange }: { tint: TintKey; onChange: (key: TintKey) => void }) {
  return (
    <DropdownMenu>
      <DropdownMenuTrigger render={<Button variant="ghost" size="icon" aria-label="Staff color" />}>
        <Icon icon={PaintBoardIcon} />
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="min-w-44">
        <DropdownMenuGroup>
          <DropdownMenuLabel>Staff color (for now)</DropdownMenuLabel>
          <DropdownMenuRadioGroup value={tint} onValueChange={(value) => onChange(value as TintKey)}>
            {TINTS.map((t) => (
              <DropdownMenuRadioItem key={t.key} value={t.key}>
                <span
                  aria-hidden
                  className="size-3 rounded-full"
                  style={{ background: `oklch(0.6 ${0.13 * t.c} ${t.h})` }}
                />
                {t.label}
              </DropdownMenuRadioItem>
            ))}
          </DropdownMenuRadioGroup>
        </DropdownMenuGroup>
      </DropdownMenuContent>
    </DropdownMenu>
  )
}
