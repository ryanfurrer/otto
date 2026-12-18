"use client"

/*
 * The list row pattern (FB-85): on/off switch or picker, then icon buttons for the main actions, then a ⋯ menu
 * for the rest. The preview at /brand/design-system/list-rows uses it. It moves to components/app/ and replaces
 * RowActions when the lists switch over, in a follow-up PR.
 */

import * as React from "react"
import Link from "next/link"
import { MoreHorizontalIcon } from "@hugeicons/core-free-icons"
import { cn } from "cn"

import type { RowAction } from "@/components/app/row-actions"
import { Button } from "@/components/ui/button"
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu"
import { Icon } from "@/components/ui/icon"
import { ItemActions } from "@/components/ui/item"
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip"

export type { RowAction }

/**
 * A main action, shown on the row as an icon button. With `href` it's a link: to the item's page, or to Discord
 * with `external`.
 */
export type RowButton = {
  label: string
  icon: RowAction["icon"]
  onSelect?: () => void
  href?: string
  external?: boolean
  disabled?: boolean
  /** What a screen reader hears, when "label name" doesn't read well ("Open Mika's message in Discord"). */
  ariaLabel?: string
}

/** Put on `<Item variant="outline">`: the row's end stays on the first line, on every screen. */
export const ROW = "flex-nowrap"

/** Put on the row's `ItemTitle`: badges wrap under a long name instead of squeezing it. */
export const TITLE = "flex-wrap gap-y-1.5"

/** An icon button with a tooltip. Its label names the row, so "Edit Kudos" and "Edit Bans" can be told apart. */
export function RowIconButton({ name, action, className }: { name: string; action: RowButton; className?: string }) {
  const link = action.href ? (
    action.external ? (
      <a href={action.href} target="_blank" rel="noopener noreferrer" />
    ) : (
      <Link href={action.href} />
    )
  ) : undefined
  return (
    <Tooltip>
      <TooltipTrigger
        render={
          <Button
            variant="ghost"
            size="icon"
            aria-label={action.ariaLabel ?? `${action.label} ${name}`}
            disabled={action.disabled}
            onClick={action.onSelect}
            className={className}
            render={link}
          />
        }
      >
        <Icon icon={action.icon} />
      </TooltipTrigger>
      <TooltipContent>{action.label}</TooltipContent>
    </Tooltip>
  )
}

/** The ⋯ button and its menu. Items keep their order, with destructive ones moved last. No line before them. */
export function RowMoreMenu({ name, actions, className }: { name: string; actions: RowAction[]; className?: string }) {
  return (
    <DropdownMenu>
      <DropdownMenuTrigger
        render={<Button variant="ghost" size="icon" aria-label={`More for ${name}`} className={className} />}
      >
        <Icon icon={MoreHorizontalIcon} />
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-auto min-w-44">
        {menuOrder(actions).map((action) => (
          <DropdownMenuItem
            key={action.label}
            variant={action.destructive ? "destructive" : "default"}
            disabled={action.disabled}
            onClick={action.onSelect}
          >
            <Icon icon={action.icon} />
            {action.label}
          </DropdownMenuItem>
        ))}
      </DropdownMenuContent>
    </DropdownMenu>
  )
}

/** The menu's order: everything as given, then the destructive ones. */
export function menuOrder(actions: RowAction[]) {
  return [...actions.filter((action) => !action.destructive), ...actions.filter((action) => action.destructive)]
}

/**
 * A row's end: `children` (the on/off switch or a picker), then an icon button per main action, then ⋯ for the
 * rest. The same on every screen. Centered beside short rows; `top` pins it to the top corner of tall ones
 * (a summary, a saved message). Renders nothing when there's nothing to show.
 */
export function ListRowActions({
  name,
  buttons = [],
  more = [],
  top,
  className,
  children,
}: {
  /** The item's name, for the buttons' labels. */
  name: string
  buttons?: RowButton[]
  more?: RowAction[]
  top?: boolean
  className?: string
  children?: React.ReactNode
}) {
  if (!children && buttons.length === 0 && more.length === 0) return null
  return (
    <ItemActions className={cn("shrink-0 gap-1", top && "self-start", className)}>
      {children && <div className="me-1 flex items-center gap-2">{children}</div>}
      {buttons.map((action) => (
        <RowIconButton key={action.label} name={name} action={action} />
      ))}
      {more.length > 0 && <RowMoreMenu name={name} actions={more} />}
    </ItemActions>
  )
}
