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
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu"

/**
 * TEMPORARY: the staff area's color isn't picked yet, so staff pages have a
 * picker to try each one live. Remove this file (and the picker in the staff
 * layout) once one is chosen, and set it in globals.css.
 */
const TINTS = [
  { key: "teal", label: "Teal", h: 190 },
  { key: "indigo", label: "Indigo", h: 275 },
  { key: "blue", label: "Blue", h: 245 },
  { key: "emerald", label: "Emerald", h: 160 },
  { key: "rose", label: "Rose", h: 10 },
  { key: "amber", label: "Amber", h: 75 },
  { key: "slate", label: "Slate", h: 255 },
  { key: "gray", label: "No tint", h: 0 },
] as const

/** Multiplies every tint's chroma. "Subtle" (1) is the base in globals.css. */
const STRENGTHS = [
  { key: "faint", label: "Faint", c: 0.5 },
  { key: "subtle", label: "Subtle", c: 1 },
  { key: "medium", label: "Medium", c: 1.8 },
  { key: "strong", label: "Strong", c: 3 },
] as const

type TintKey = (typeof TINTS)[number]["key"]
type StrengthKey = (typeof STRENGTHS)[number]["key"]
type Choice = { tint: TintKey; strength: StrengthKey }

const STORAGE_KEY = "otto-staff-tint"
const STRENGTH_KEY = "otto-staff-tint-strength"
const DEFAULT: Choice = { tint: "teal", strength: "subtle" }

function apply({ tint, strength }: Choice) {
  const t = TINTS.find((x) => x.key === tint) ?? TINTS[0]
  const c = tint === "gray" ? 0 : (STRENGTHS.find((x) => x.key === strength) ?? STRENGTHS[1]).c
  // Slate is a grayer blue: a third of the tint.
  const chroma = tint === "slate" ? c / 3 : c
  const root = document.documentElement
  root.style.setProperty("--staff-h", String(t.h))
  root.style.setProperty("--staff-c", String(chroma))
}

/** Puts the saved tint on the page while a staff page is open. */
export function useStaffTint() {
  const [choice, setChoice] = React.useState<Choice>(DEFAULT)

  React.useLayoutEffect(() => {
    const tint = localStorage.getItem(STORAGE_KEY) as TintKey | null
    const strength = localStorage.getItem(STRENGTH_KEY) as StrengthKey | null
    setChoice({
      tint: tint && TINTS.some((t) => t.key === tint) ? tint : DEFAULT.tint,
      strength: strength && STRENGTHS.some((t) => t.key === strength) ? strength : DEFAULT.strength,
    })
  }, [])

  React.useLayoutEffect(() => {
    apply(choice)
    return () => {
      document.documentElement.style.removeProperty("--staff-h")
      document.documentElement.style.removeProperty("--staff-c")
    }
  }, [choice])

  const choose = React.useCallback((next: Choice) => {
    localStorage.setItem(STORAGE_KEY, next.tint)
    localStorage.setItem(STRENGTH_KEY, next.strength)
    setChoice(next)
  }, [])

  return [choice, choose] as const
}

export function StaffTintPicker({ value, onChange }: { value: Choice; onChange: (next: Choice) => void }) {
  return (
    <DropdownMenu>
      <DropdownMenuTrigger render={<Button variant="ghost" size="icon" aria-label="Staff color" />}>
        <Icon icon={PaintBoardIcon} />
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="min-w-44">
        <DropdownMenuGroup>
          <DropdownMenuLabel>Staff color (for now)</DropdownMenuLabel>
          <DropdownMenuRadioGroup
            value={value.tint}
            onValueChange={(tint) => onChange({ ...value, tint: tint as TintKey })}
          >
            {TINTS.map((t) => (
              <DropdownMenuRadioItem key={t.key} value={t.key} closeOnClick={false}>
                <span
                  aria-hidden
                  className="size-3 rounded-full ring-1 ring-foreground/15"
                  style={{ background: t.key === "gray" ? "oklch(0.6 0 0)" : `oklch(0.62 ${t.key === "slate" ? 0.04 : 0.11} ${t.h})` }}
                />
                {t.label}
              </DropdownMenuRadioItem>
            ))}
          </DropdownMenuRadioGroup>
        </DropdownMenuGroup>
        <DropdownMenuSeparator />
        <DropdownMenuGroup>
          <DropdownMenuLabel>Tint strength</DropdownMenuLabel>
          <DropdownMenuRadioGroup
            value={value.strength}
            onValueChange={(strength) => onChange({ ...value, strength: strength as StrengthKey })}
          >
            {STRENGTHS.map((t) => (
              <DropdownMenuRadioItem
                key={t.key}
                value={t.key}
                closeOnClick={false}
                disabled={value.tint === "gray"}
              >
                {t.label}
              </DropdownMenuRadioItem>
            ))}
          </DropdownMenuRadioGroup>
        </DropdownMenuGroup>
      </DropdownMenuContent>
    </DropdownMenu>
  )
}
