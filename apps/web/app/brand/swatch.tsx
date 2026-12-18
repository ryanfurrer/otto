"use client"

import type * as React from "react"
import { Copy01Icon, Tick02Icon } from "@hugeicons/core-free-icons"
import { cn } from "cn"

import { useCopy } from "@/components/app/copy-button"
import { Icon } from "@/components/ui/icon"

/**
 * A color you can click to copy its hex. The copy icon sits in the corner on hover, on focus and on touch
 * screens, and turns into a check once it's copied.
 */
export function Swatch({
  name,
  hex,
  style,
  className,
  children,
}: {
  name: string
  /** What's copied, like "#F5E3F0". Empty while it's still being read, which turns the button off. */
  hex: string
  style: React.CSSProperties
  className?: string
  /** Drawn in the swatch, like a text sample. */
  children?: React.ReactNode
}) {
  const { copied, copy } = useCopy()
  return (
    <button
      type="button"
      aria-label={`Copy ${name} (${hex})`}
      disabled={!hex}
      onClick={() => copy(hex, { title: `Copied ${name}`, description: hex })}
      className={cn(
        "group/swatch relative flex items-end rounded-2xl p-3 text-start outline-none focus-visible:ring-3 focus-visible:ring-ring/50",
        className
      )}
      style={style}
    >
      {children}
      <span
        className={cn(
          "absolute end-2 top-2 flex size-6 items-center justify-center rounded-full bg-background/90 text-foreground shadow-sm transition-opacity",
          copied
            ? "opacity-100"
            : "opacity-0 group-hover/swatch:opacity-100 group-focus-visible/swatch:opacity-100 pointer-coarse:opacity-100"
        )}
      >
        <Icon icon={copied ? Tick02Icon : Copy01Icon} className="size-3.5" />
      </span>
    </button>
  )
}
