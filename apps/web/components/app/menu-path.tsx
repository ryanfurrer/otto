import * as React from "react"
import { ArrowRight01Icon } from "@hugeicons/core-free-icons"

import { Icon } from "@/components/ui/icon"
import { cn } from "@/lib/utils"

/**
 * A path through a menu, like Apps, then Summarize from here. An arrow icon
 * sits between the steps; screen readers hear "then".
 */
export function MenuPath({ steps, className }: { steps: string[]; className?: string }) {
  return (
    <span className={cn("inline-flex flex-wrap items-center gap-x-1 align-bottom text-foreground", className)}>
      {steps.map((step, i) => (
        <React.Fragment key={step}>
          {i > 0 && (
            <>
              <Icon icon={ArrowRight01Icon} aria-hidden className="size-3.5 shrink-0 text-muted-foreground" />
              <span className="sr-only">then</span>
            </>
          )}
          <span>{step}</span>
        </React.Fragment>
      ))}
    </span>
  )
}
