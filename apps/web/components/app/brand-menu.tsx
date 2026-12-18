"use client"

import type * as React from "react"
import Link from "next/link"
import { Book02Icon, Download04Icon, Image02Icon, PaintBoardIcon } from "@hugeicons/core-free-icons"

import {
  ContextMenu,
  ContextMenuContent,
  ContextMenuItem,
  ContextMenuSeparator,
  ContextMenuTrigger,
} from "@/components/ui/context-menu"
import { Icon } from "@/components/ui/icon"

/** The real logo, even in `next dev` (where BRAND.logo is the test bot's). */
const LOGO_FILE = "/otto-logo.png"

/**
 * Right-click Otto's logo for the brand pages and the logo itself, like many
 * sites do. `children` is the logo link; a normal click still goes home.
 */
export function BrandMenu({ children }: { children: React.ReactElement }) {
  return (
    <ContextMenu>
      <ContextMenuTrigger render={children} />
      <ContextMenuContent className="min-w-44">
        <ContextMenuItem render={<Link href="/brand" />}>
          <Icon icon={Book02Icon} />
          Brand guide
        </ContextMenuItem>
        <ContextMenuItem render={<Link href="/brand/assets" />}>
          <Icon icon={Image02Icon} />
          Assets
        </ContextMenuItem>
        <ContextMenuItem render={<Link href="/brand/design-system" />}>
          <Icon icon={PaintBoardIcon} />
          Design system
        </ContextMenuItem>
        <ContextMenuSeparator />
        <ContextMenuItem render={<a href={LOGO_FILE} download="otto-logo.png" />}>
          <Icon icon={Download04Icon} />
          Download logo
        </ContextMenuItem>
      </ContextMenuContent>
    </ContextMenu>
  )
}
