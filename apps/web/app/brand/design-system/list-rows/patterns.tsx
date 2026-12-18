"use client"

/*
 * Proposed list row patterns (FB-85). Design only: nothing in the dashboard uses these yet. Each pattern is a
 * real component built from the same parts as today's rows (Item, DropdownMenu, Button, Switch), so the preview
 * at /brand/design-system/list-rows shows what shipping it would look like. Once one is picked, it moves to
 * components/app/ and replaces RowActions.
 */

import * as React from "react"
import { ArrowRight01Icon, MoreHorizontalIcon } from "@hugeicons/core-free-icons"
import { cn } from "cn"

import type { RowAction } from "@/components/app/row-actions"
import { Button } from "@/components/ui/button"
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu"
import { Icon } from "@/components/ui/icon"
import { ItemActions } from "@/components/ui/item"
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip"

export type { RowAction }

/** The menu's items: everything else in the order given, then the destructive ones after a line. */
function MenuItems({ actions }: { actions: RowAction[] }) {
  const safe = actions.filter((action) => !action.destructive)
  const destructive = actions.filter((action) => action.destructive)
  return (
    <>
      {safe.map((action) => (
        <DropdownMenuItem key={action.label} disabled={action.disabled} onClick={action.onSelect}>
          <Icon icon={action.icon} />
          {action.label}
        </DropdownMenuItem>
      ))}
      {safe.length > 0 && destructive.length > 0 && <DropdownMenuSeparator />}
      {destructive.map((action) => (
        <DropdownMenuItem key={action.label} variant="destructive" disabled={action.disabled} onClick={action.onSelect}>
          <Icon icon={action.icon} />
          {action.label}
        </DropdownMenuItem>
      ))}
    </>
  )
}

/** The ⋯ button and its menu, labelled with the row's name so a screen reader knows whose menu it is. */
function MoreMenu({ name, actions, className }: { name: string; actions: RowAction[]; className?: string }) {
  return (
    <DropdownMenu>
      <DropdownMenuTrigger
        render={<Button variant="ghost" size="icon" aria-label={`More for ${name}`} className={className} />}
      >
        <Icon icon={MoreHorizontalIcon} />
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-auto min-w-44">
        <MenuItems actions={actions} />
      </DropdownMenuContent>
    </DropdownMenu>
  )
}

/**
 * The row's end, top-aligned so it sits in the same corner however tall the row gets, and never wraps under the
 * text. The row needs `flex-nowrap` (see ROW).
 */
function RowEnd({ className, children }: { className?: string; children: React.ReactNode }) {
  return <ItemActions className={cn("shrink-0 self-start", className)}>{children}</ItemActions>
}

/** Classes every proposed row adds to `<Item variant="outline">`: the end stays on the first line on phones. */
export const ROW = "flex-nowrap"

/** Classes for the row's `ItemTitle`: badges wrap under a long name instead of squeezing it to nothing. */
export const TITLE = "flex-wrap gap-y-1.5"

/* A: one ⋯ menu, at the end of the row, on every screen */

/**
 * Pattern A. Every action goes in one ⋯ menu at the row's end, on every screen size. A control that shows a
 * state (an on/off switch, a picker) stays out, just before the ⋯, so it can be read and flipped in one tap.
 */
export function RowMenu({
  name,
  actions,
  children,
}: {
  name: string
  actions: RowAction[]
  children?: React.ReactNode
}) {
  return (
    <RowEnd>
      {children}
      {actions.length > 0 && <MoreMenu name={name} actions={actions} />}
    </RowEnd>
  )
}

/* B: the main action as a button, the rest in ⋯ */

/**
 * Pattern B. The row's main action (Edit, Manage) is a labelled button; the rest go in the ⋯ menu. On phones
 * the button shrinks to its icon so the text keeps its width. The name opens the same thing as the button.
 */
export function RowButtonAndMenu({
  name,
  primary,
  actions,
  children,
}: {
  name: string
  primary?: RowAction
  actions: RowAction[]
  children?: React.ReactNode
}) {
  return (
    <RowEnd>
      {children}
      {primary && (
        <>
          <Button variant="outline" size="sm" className="max-sm:hidden" onClick={primary.onSelect}>
            <Icon icon={primary.icon} data-icon="inline-start" />
            {primary.label}
          </Button>
          <Tooltip>
            <TooltipTrigger
              render={
                <Button
                  variant="outline"
                  size="icon"
                  aria-label={`${primary.label} ${name}`}
                  className="sm:hidden"
                  onClick={primary.onSelect}
                />
              }
            >
              <Icon icon={primary.icon} />
            </TooltipTrigger>
            <TooltipContent>{primary.label}</TooltipContent>
          </Tooltip>
        </>
      )}
      {actions.length > 0 && <MoreMenu name={name} actions={actions} />}
    </RowEnd>
  )
}

/* C: the whole row opens it */

/**
 * Pattern C, the row: put on `<Item variant="outline">` with ROW. The name's button stretches over the whole
 * row, so a click anywhere opens the item; the row lights up on hover and shows the focus ring.
 */
export const CLICKABLE_ROW = cn(
  "relative has-[[data-row-open]:hover]:bg-muted",
  "has-[[data-row-open]:focus-visible]:border-ring has-[[data-row-open]:focus-visible]:ring-[3px] has-[[data-row-open]:focus-visible]:ring-ring/50"
)

/** Pattern C, the name: a button (or link, with `render`) whose click area covers the row. */
export function RowOpen({
  onOpen,
  render,
  children,
}: {
  onOpen?: () => void
  render?: React.ReactElement
  children: React.ReactNode
}) {
  const className = "min-w-0 truncate text-start outline-none after:absolute after:inset-0 after:rounded-2xl"
  if (render) return React.cloneElement(render, { "data-row-open": "", className } as object, children)
  return (
    <button type="button" data-row-open="" className={className} onClick={onOpen}>
      {children}
    </button>
  )
}

/**
 * Pattern C, the end: controls and the ⋯ sit above the stretched name so they still take their own clicks.
 * `page` adds a chevron for rows that open their own page rather than a dialog.
 */
export function RowOpenEnd({
  name,
  actions,
  page,
  children,
}: {
  name: string
  actions: RowAction[]
  page?: boolean
  children?: React.ReactNode
}) {
  return (
    <RowEnd className="relative z-10">
      {children}
      {actions.length > 0 && <MoreMenu name={name} actions={actions} />}
      {page && (
        <span className="flex size-8 items-center justify-center" aria-hidden="true">
          <Icon icon={ArrowRight01Icon} className="size-4 text-muted-foreground" />
        </span>
      )}
    </RowEnd>
  )
}

/* For the preview: a menu drawn open */

/**
 * A picture of an open ⋯ menu, for the preview page and its screenshots (a real menu only opens on a click).
 * Same classes as DropdownMenuContent and DropdownMenuItem.
 */
export function OpenMenuPicture({ actions, className }: { actions: RowAction[]; className?: string }) {
  const item = "flex min-h-7 items-center gap-2 rounded-xl px-2 py-1.5 text-sm [&_svg]:size-4 [&_svg]:shrink-0"
  const safe = actions.filter((action) => !action.destructive)
  const destructive = actions.filter((action) => action.destructive)
  return (
    <div
      aria-hidden="true"
      className={cn(
        "absolute end-0 top-full z-20 mt-1 w-max min-w-44 rounded-2xl bg-popover p-1 text-popover-foreground shadow-lg ring-1 ring-foreground/5 dark:ring-foreground/10",
        className
      )}
    >
      {safe.map((action, index) => (
        <div key={action.label} className={cn(item, index === 0 && "bg-accent text-accent-foreground")}>
          <Icon icon={action.icon} />
          {action.label}
        </div>
      ))}
      {safe.length > 0 && destructive.length > 0 && <div className="-mx-1 my-1 h-px bg-border/50" />}
      {destructive.map((action) => (
        <div key={action.label} className={cn(item, "text-destructive")}>
          <Icon icon={action.icon} />
          {action.label}
        </div>
      ))}
    </div>
  )
}
