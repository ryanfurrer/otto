"use client"

import type * as React from "react"
import { MoreHorizontalIcon } from "@hugeicons/core-free-icons"

import { Button } from "@/components/ui/button"
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu"
import { Icon } from "@/components/ui/icon"
import { ItemActions } from "@/components/ui/item"
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip"
import { cn } from "@/lib/utils"

/** Puts a row's buttons on their own line under the text on phones, at the end. */
export const ROW_ACTIONS_BELOW_ON_PHONES = "max-sm:basis-full max-sm:justify-end"

/**
 * For a horizontal Field with a button (like the Danger zone's): on phones the button goes under the text, at
 * the end, so the text keeps the full width.
 */
export const FIELD_ACTION_BELOW_ON_PHONES = [
  // Same `has-` selectors as the Field's grid, so these are as specific and win on phones.
  "max-sm:has-[>[data-slot=field-content]]:grid-cols-1",
  "max-sm:has-[>[data-slot=field-content]]:[&>:not([data-slot=field-content])]:col-start-1",
  // The grid places a button across both text rows; its rule sorts after this one, so this needs the `!`.
  "max-sm:[&>:not([data-slot=field-content])]:row-auto!",
  "max-sm:[&>:not([data-slot=field-content])]:justify-self-end",
].join(" ")

/**
 * For a CardHeader with a CardAction: on phones the action goes under the title and description, at the end, so
 * a long title isn't cut short. Put `.header` on the CardHeader and `.action` on the CardAction.
 */
export const CARD_ACTION_BELOW_ON_PHONES = {
  // Same `has-` selector as the header's grid, so it's as specific and wins on phones.
  header: "max-sm:has-data-[slot=card-action]:grid-cols-1",
  action: "max-sm:col-start-1 max-sm:row-start-3 max-sm:justify-self-end",
}

export type RowAction = {
  label: string
  icon: React.ComponentProps<typeof Icon>["icon"]
  onSelect: () => void
  disabled?: boolean
  destructive?: boolean
}

/**
 * A list row's buttons. Wide screens get an icon button per action beside the
 * text; phones get one ⋯ menu on its own line under the text, so the text
 * keeps the full width. `children` (like an on/off switch) shows on every screen.
 */
export function RowActions({
  actions,
  className,
  children,
}: {
  actions: RowAction[]
  className?: string
  children?: React.ReactNode
}) {
  return (
    <ItemActions className={cn(ROW_ACTIONS_BELOW_ON_PHONES, className)}>
      <div className="hidden items-center gap-1 sm:flex">
        {actions.map((action) => (
          <Tooltip key={action.label}>
            <TooltipTrigger
              render={
                <Button
                  variant="ghost"
                  size="icon"
                  aria-label={action.label}
                  disabled={action.disabled}
                  onClick={action.onSelect}
                />
              }
            >
              <Icon icon={action.icon} />
            </TooltipTrigger>
            <TooltipContent>{action.label}</TooltipContent>
          </Tooltip>
        ))}
      </div>
      <DropdownMenu>
        <DropdownMenuTrigger
          render={<Button variant="ghost" size="icon" aria-label="More actions" className="sm:hidden" />}
        >
          <Icon icon={MoreHorizontalIcon} />
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end" className="w-auto min-w-40">
          {actions.map((action) => (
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
      {children}
    </ItemActions>
  )
}
