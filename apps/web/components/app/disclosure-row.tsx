"use client"

import * as React from "react"
import { Collapsible } from "@base-ui/react/collapsible"
import { ArrowDown01Icon } from "@hugeicons/core-free-icons"

import { SECTION_SCROLL_MARGIN } from "@/components/app/section-scroll-margin"
import { Icon } from "@/components/ui/icon"
import { useRevealGrowth } from "@/lib/use-reveal-growth"
import { cn } from "@/lib/utils"

/** A folded group of fields. Its line says the current value, so nobody has to open it to know what's set. */
export function DisclosureRow({
  label,
  value,
  problem,
  children,
}: {
  label: string
  /** What it's set to. Leave it out when the fold holds something to read, and the label takes the line. */
  value?: React.ReactNode
  /** What's missing inside. It replaces the value, so a fold never hides why a form can't be saved. */
  problem?: string | null
  children: React.ReactNode
}) {
  const row = React.useRef<HTMLDivElement>(null)
  const panel = useRevealGrowth(row)
  const line = problem ?? value
  return (
    <Collapsible.Root ref={row} className={cn("max-sm:scroll-mb-14", SECTION_SCROLL_MARGIN)}>
      <Collapsible.Trigger className="group/disclosure @container flex min-h-11 w-full cursor-pointer items-start gap-4 py-3 text-start text-sm outline-none focus-visible:ring-3 focus-visible:ring-ring/50">
        <span className="flex min-w-0 flex-1 flex-col gap-1 @[14rem]:flex-row @[14rem]:gap-4">
          <span className={cn("font-medium", line && "@[14rem]:w-20 @[14rem]:shrink-0 sm:@[14rem]:w-24")}>{label}</span>
          {line && (
            <span
              className={cn(
                "min-w-0 text-pretty text-muted-foreground group-hover/disclosure:text-foreground @[14rem]:flex-1",
                problem && "text-warning"
              )}
            >
              {line}
            </span>
          )}
        </span>
        <Icon
          icon={ArrowDown01Icon}
          className="mt-0.5 size-4 shrink-0 text-muted-foreground transition-transform duration-200 group-hover/disclosure:text-foreground group-data-panel-open/disclosure:rotate-180 motion-reduce:transition-none"
        />
      </Collapsible.Trigger>
      <Collapsible.Panel
        ref={panel}
        className="h-(--collapsible-panel-height) overflow-clip transition-[height] duration-200 ease-out [overflow-clip-margin:4px] data-ending-style:h-0 data-starting-style:h-0 motion-reduce:transition-none"
      >
        <div className="flex flex-col gap-6 pt-3 pb-6">{children}</div>
      </Collapsible.Panel>
    </Collapsible.Root>
  )
}
