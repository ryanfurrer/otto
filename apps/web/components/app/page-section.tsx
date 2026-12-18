import type * as React from "react"
import { cn } from "cn"

/**
 * A heading over a group of related cards on a settings page, like "AI" on Settings. The cards inside
 * keep the page's `gap-10` between them.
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
    <section id={id} aria-labelledby={`${id}-title`} className={cn("flex scroll-mt-6 flex-col gap-6", className)}>
      <h2 id={`${id}-title`} className="trim-y text-lg font-semibold">
        {title}
      </h2>
      <div className="flex flex-col gap-10">{children}</div>
    </section>
  )
}
