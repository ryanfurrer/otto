import type * as React from "react"
import { cn } from "cn"

import { SECTION_SCROLL_MARGIN } from "@/components/app/section-scroll-margin"

/**
 * A heading over a group of related cards on a settings page, like "AI" on Settings. The cards inside
 * keep the page's `gap-10` between them. A page with a `SectionNavLayout` links to the section by its `id`.
 */
export function PageSection({
  id,
  title,
  className,
  children,
}: {
  id: string
  title: string
  className?: string
  children: React.ReactNode
}) {
  return (
    <section
      id={id}
      aria-labelledby={`${id}-title`}
      className={cn("flex flex-col gap-6", SECTION_SCROLL_MARGIN, className)}
    >
      <h2 id={`${id}-title`} className="trim-y text-lg font-semibold">
        {title}
      </h2>
      <div className="flex flex-col gap-10">{children}</div>
    </section>
  )
}
