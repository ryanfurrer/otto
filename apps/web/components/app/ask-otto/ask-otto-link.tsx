"use client"

import Link from "next/link"
import { usePathname } from "next/navigation"
import { AiChat02Icon } from "@hugeicons/core-free-icons"

import { Button } from "@/components/ui/button"
import { Icon } from "@/components/ui/icon"

/** Ask Otto's icon, in the sidebar and on the floating link. */
export const ASK_OTTO_ICON = AiChat02Icon

/**
 * A small "Ask Otto" link that floats at the bottom right of every manage page
 * except Ask Otto itself. It only opens the page: no panel or popover. Put it
 * last in the page, after the content: its spacer keeps the end of the page
 * clear of it.
 */
export function AskOttoLink({ guildId }: { guildId: string }) {
  const pathname = usePathname()
  const href = `/g/${guildId}/ask`
  if (pathname === href) return null
  return (
    <>
      <div aria-hidden className="h-8 shrink-0" />
      <Button
        variant="outline"
        size="sm"
        // Solid in both modes (and on hover), so the page doesn't show through it.
        className="fixed end-4 bottom-4 z-10 bg-background shadow-sm md:end-6 md:bottom-6 dark:bg-background dark:hover:bg-muted"
        render={<Link href={href} />}
      >
        <Icon icon={ASK_OTTO_ICON} data-icon="inline-start" />
        Ask Otto
      </Button>
    </>
  )
}
