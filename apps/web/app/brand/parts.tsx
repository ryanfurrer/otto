import type * as React from "react"
import { cn } from "cn"

/**
 * A section of a brand page: a heading, a sentence on what it covers, then its content. Sections are
 * spaced `gap-10` apart by the page, like the rest of the dashboard.
 */
export function BrandSection({
  id,
  title,
  description,
  className,
  children,
}: {
  id?: string
  title: string
  description?: React.ReactNode
  className?: string
  children: React.ReactNode
}) {
  return (
    <section id={id} aria-labelledby={id && `${id}-title`} className={cn("flex scroll-mt-6 flex-col gap-6", className)}>
      <div className="flex flex-col gap-3">
        <h2 id={id && `${id}-title`} className="trim-y text-lg font-semibold">
          {title}
        </h2>
        {description && <p className="max-w-prose text-sm text-pretty text-muted-foreground">{description}</p>}
      </div>
      {children}
    </section>
  )
}

/** A small muted label over a specimen, like "Disabled" or "On dark". */
export function SpecimenLabel({ className, children }: { className?: string; children: React.ReactNode }) {
  return <p className={cn("trim-y text-xs font-medium text-muted-foreground", className)}>{children}</p>
}

/** A do or don't, with a mark so it isn't told apart by color alone. */
export function Rule({ kind, children }: { kind: "do" | "dont"; children: React.ReactNode }) {
  return (
    <li className="flex gap-2 text-sm">
      <span
        aria-label={kind === "do" ? "Do" : "Don't"}
        className={cn("w-4 shrink-0 text-center font-medium", kind === "do" ? "text-success" : "text-destructive")}
      >
        {kind === "do" ? "✓" : "✕"}
      </span>
      <span className="text-pretty">{children}</span>
    </li>
  )
}
