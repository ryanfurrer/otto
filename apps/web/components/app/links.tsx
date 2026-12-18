import type * as React from "react"
import Link from "next/link"
import { ArrowLeft01Icon, ArrowRight01Icon } from "@hugeicons/core-free-icons"

import { GHOST_BLEED } from "@/components/app/ghost-bleed"
import { Button } from "@/components/ui/button"
import { Icon } from "@/components/ui/icon"
import { cn } from "@/lib/utils"

/**
 * A borderless link ending in a chevron, like "All leaderboards ›", at the end
 * of a heading row or a card's header. Its box is invisible until hovered, so
 * it's pulled out with `GHOST_BLEED`: the chevron lines up with the content's
 * edge below, and the text sits on the heading's line instead of hanging below it.
 */
export function MoreLink({
  href,
  className,
  children,
}: {
  href: string
  className?: string
  children: React.ReactNode
}) {
  return (
    <Button variant="ghost" size="sm" className={cn(GHOST_BLEED.smEnd, className)} render={<Link href={href} />}>
      {children}
      <Icon icon={ArrowRight01Icon} data-icon="inline-end" className="chevron-bleed-e" />
    </Button>
  )
}

/**
 * "‹ Trackers" above a page's heading. A plain link, not a button, so nothing
 * pads it; the chevron is pulled out by its built-in space, so its stroke
 * lines up with the heading's left edge.
 */
export function BackLink({ href, children }: { href: string; children: React.ReactNode }) {
  return (
    <Link
      href={href}
      className="flex w-fit items-center gap-1 text-sm text-muted-foreground transition-colors hover:text-foreground"
    >
      <Icon icon={ArrowLeft01Icon} className="chevron-bleed-s size-4" />
      {children}
    </Link>
  )
}

/**
 * A link inside a sentence of muted text, like "Set one up" in "No trackers
 * are on. Set one up to start a leaderboard." Put it on a Link or a button.
 */
export const TEXT_LINK = "text-foreground underline underline-offset-4"
