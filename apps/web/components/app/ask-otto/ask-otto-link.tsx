"use client"

import Link from "next/link"
import { usePathname } from "next/navigation"
import { AiChat02Icon } from "@hugeicons/core-free-icons"

import { Button } from "@/components/ui/button"
import { Icon } from "@/components/ui/icon"
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip"
import { useMediaQuery } from "@/lib/use-media-query"

/** Ask Otto's icon, in the sidebar and on the floating link. */
export const ASK_OTTO_ICON = AiChat02Icon

/**
 * A small "Ask Otto" link that floats at the bottom right of every manage page
 * except Ask Otto itself. It only opens the page: no panel or popover. Put it
 * last in the page, after the content: its spacer keeps the end of the page
 * clear of it. On phones it's just the icon, so it covers less.
 */
export function AskOttoLink({ guildId }: { guildId: string }) {
  const pathname = usePathname()
  // The label is hidden under `sm`; a mouse there gets it as a tooltip instead.
  const iconOnlyWithHover = useMediaQuery("(hover: hover) and (width < 40rem)")
  const href = `/g/${guildId}/ask`
  if (pathname === href) return null
  return (
    <>
      <div aria-hidden className="h-10 shrink-0 sm:h-8" />
      <Tooltip disabled={!iconOnlyWithHover}>
        <TooltipTrigger
          render={
            <Button
              variant="outline"
              size="sm"
              aria-label="Ask Otto"
              // Solid in both modes (and on hover), so the page doesn't show through it.
              // On phones, a square big enough to tap; from `sm` up, the usual icon-and-label padding.
              className="fixed end-4 bottom-4 z-10 bg-background shadow-sm max-sm:size-9 max-sm:px-0 sm:ps-2 md:end-6 md:bottom-6 dark:bg-background dark:hover:bg-muted"
              render={<Link href={href} />}
            />
          }
        >
          <Icon icon={ASK_OTTO_ICON} />
          <span className="max-sm:hidden">Ask Otto</span>
        </TooltipTrigger>
        <TooltipContent side="left">Ask Otto</TooltipContent>
      </Tooltip>
    </>
  )
}
