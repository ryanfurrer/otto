"use client"

import * as React from "react"
import { Radio as RadioPrimitive } from "@base-ui/react/radio"
import { RadioGroup as RadioGroupPrimitive } from "@base-ui/react/radio-group"
import { cn } from "cn"

import { SELECTION_MARKER } from "@/components/ui/selection-marker"
import { useSlidingSelection } from "@/hooks/use-sliding-selection"

export type SegmentedOption<T extends string> = { value: T; label: React.ReactNode; disabled?: boolean }

/**
 * A setting with a few short choices, saved with the form. It looks like the contained tabs on purpose,
 * but it's a radio group: arrow keys move between choices, and it holds a value rather than switching a view.
 */
function SegmentedControl<T extends string>({
  value,
  onValueChange,
  options,
  className,
  ...props
}: Omit<RadioGroupPrimitive.Props, "value" | "onValueChange" | "defaultValue"> & {
  value: T
  onValueChange: (value: T) => void
  options: readonly SegmentedOption<T>[]
}) {
  const track = useSlidingSelection<HTMLDivElement>()
  return (
    <RadioGroupPrimitive
      ref={track}
      data-slot="segmented-control"
      value={value}
      onValueChange={(next) => onValueChange(next as T)}
      className={cn(
        "isolate inline-flex h-8 w-fit max-w-full items-center rounded-2xl bg-muted p-[3px] text-muted-foreground dark:bg-background dark:inset-ring dark:inset-ring-border",
        // In a dialog, popover or sheet the page color would look like a hole, so the track takes the surface's color.
        "dark:in-data-[slot=alert-dialog-content]:bg-transparent dark:in-data-[slot=dialog-content]:bg-transparent dark:in-data-[slot=popover-content]:bg-transparent dark:in-data-[slot=sheet-content]:bg-transparent",
        className
      )}
      {...props}
    >
      {options.map((option) => (
        <RadioPrimitive.Root
          key={option.value}
          value={option.value}
          disabled={option.disabled}
          data-slot="segmented-control-item"
          className={cn(
            "inline-flex h-[calc(100%-1px)] min-w-0 flex-auto items-center justify-center gap-1.5 rounded-2xl border border-transparent px-1.5 py-0.5 text-sm font-medium whitespace-nowrap text-muted-foreground transition-colors outline-none hover:text-foreground focus-visible:border-ring focus-visible:ring-[3px] focus-visible:ring-ring/50 disabled:pointer-events-none data-checked:text-foreground unavailable:text-muted-foreground/60 unavailable:data-checked:text-muted-foreground",
            SELECTION_MARKER
          )}
        >
          {option.label}
        </RadioPrimitive.Root>
      ))}
    </RadioGroupPrimitive>
  )
}

export { SegmentedControl }
