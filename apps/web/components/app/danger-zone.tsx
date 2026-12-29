"use client"

import * as React from "react"
import { Collapsible } from "@base-ui/react/collapsible"
import { ArrowDown01Icon } from "@hugeicons/core-free-icons"

import { Button } from "@/components/ui/button"
import { Card, CardAction, CardDescription, CardHeader, CardTitle } from "@/components/ui/card"
import { Icon } from "@/components/ui/icon"
import { cn } from "@/lib/utils"

/**
 * The last section of a settings page, folded to one line until someone asks for it, so nobody scrolling to
 * the end lands on actions that can't easily be undone. Its rows open under the header.
 */
export function DangerZone({
  description,
  children,
  className,
  ...props
}: Omit<React.ComponentProps<typeof Card>, "variant"> & { description: React.ReactNode }) {
  const [open, setOpen] = React.useState(false)
  return (
    <Collapsible.Root
      open={open}
      onOpenChange={setOpen}
      render={<Card variant="plain" className={className} {...props} />}
    >
      <CardHeader>
        <CardTitle>Danger zone</CardTitle>
        <CardDescription>{description}</CardDescription>
        {/* Centered on the title and description together, like a horizontal field's button. */}
        <CardAction className="row-[1/span_2] self-center">
          <Collapsible.Trigger
            render={
              <Button variant="outline" aria-label={open ? "Hide danger zone" : "Show danger zone"}>
                {open ? "Hide" : "Show"}
                <Icon
                  icon={ArrowDown01Icon}
                  data-icon="inline-end"
                  className={cn("transition-transform duration-200", open && "rotate-180")}
                />
              </Button>
            }
          />
        </CardAction>
      </CardHeader>
      <Collapsible.Panel
        className={cn(
          "h-(--collapsible-panel-height) px-(--card-spacing) transition-[height] duration-200 ease-out data-ending-style:h-0 data-starting-style:h-0 motion-reduce:transition-none",
          // Clipped while it grows, with room left for the buttons' focus rings.
          "overflow-clip [overflow-clip-margin:4px]"
        )}
      >
        {children}
      </Collapsible.Panel>
    </Collapsible.Root>
  )
}
