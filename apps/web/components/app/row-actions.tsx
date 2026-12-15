"use client"

import type * as React from "react"
import { MoreHorizontalIcon } from "@hugeicons/core-free-icons"

import { Button } from "@/components/ui/button"
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu"
import { Icon } from "@/components/ui/icon"
import { ItemActions } from "@/components/ui/item"
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip"

/** Puts a row's buttons on their own line under the text on phones. */
export const ROW_ACTIONS_BELOW_ON_PHONES = "max-sm:basis-full max-sm:justify-end max-sm:border-t max-sm:pt-3"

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
export function RowActions({ actions, children }: { actions: RowAction[]; children?: React.ReactNode }) {
  return (
    <ItemActions className={ROW_ACTIONS_BELOW_ON_PHONES}>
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
