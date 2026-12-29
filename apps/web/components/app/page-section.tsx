import type * as React from "react"
import { cn } from "cn"

import { SECTION_SCROLL_MARGIN } from "@/components/app/section-scroll-margin"

/**
 * A group of `SettingRow`s under a heading, like "Leaderboards" on Settings. Space separates the rows. When a
 * tab holds only this group, `titleHidden` keeps the heading for screen readers, since the tab already says it.
 */
export function PageSection({
  id,
  title,
  titleHidden = false,
  intro,
  children,
}: {
  id: string
  title: string
  titleHidden?: boolean
  intro?: React.ReactNode
  children: React.ReactNode
}) {
  return (
    <section id={id} aria-labelledby={`${id}-title`} className={cn("flex flex-col gap-6", SECTION_SCROLL_MARGIN)}>
      <div className={cn("flex flex-col gap-3", titleHidden && !intro && "sr-only")}>
        <h2 id={`${id}-title`} className={titleHidden ? "sr-only" : "trim-y text-base font-medium"}>
          {title}
        </h2>
        {intro && <p className="trim-y text-sm text-pretty text-muted-foreground">{intro}</p>}
      </div>
      <div className="flex flex-col gap-8">{children}</div>
    </section>
  )
}
