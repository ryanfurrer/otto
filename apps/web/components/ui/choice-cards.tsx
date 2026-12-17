"use client"

import * as React from "react"
import { RadioGroup as RadioGroupPrimitive } from "@base-ui/react/radio-group"
import { cn } from "cn"

import { RadioGroupItem } from "@/components/ui/radio-group"

export type ChoiceCardOption<T extends string> = {
  value: T
  label: React.ReactNode
  description?: React.ReactNode
  /** Shown inside the card while it's picked, like the channel picker for "Only these". */
  reveal?: React.ReactNode
}

/**
 * A setting whose choices each need a sentence to explain. Each choice is a card with its explanation
 * inside, and anything it needs (a picker, say) opens inside it once it's picked.
 */
function ChoiceCards<T extends string>({
  value,
  onValueChange,
  options,
  className,
  ...props
}: Omit<RadioGroupPrimitive.Props, "value" | "onValueChange" | "defaultValue"> & {
  value: T
  onValueChange: (value: T) => void
  options: readonly ChoiceCardOption<T>[]
}) {
  return (
    <RadioGroupPrimitive
      data-slot="choice-cards"
      value={value}
      onValueChange={(next) => onValueChange(next as T)}
      className={cn("flex w-full flex-col gap-2", className)}
      {...props}
    >
      {options.map((option) => (
        // The card is a box around the label, so a picker inside it doesn't pick the radio when clicked.
        <div
          key={option.value}
          data-slot="choice-card"
          className="flex flex-col rounded-2xl border transition-colors not-has-data-checked:hover:bg-input/20 has-disabled:text-muted-foreground has-data-checked:border-primary has-data-checked:has-disabled:border-muted-foreground has-data-checked:bg-input/30 has-[[role=radio]:focus-visible]:border-ring has-[[role=radio]:focus-visible]:ring-3 has-[[role=radio]:focus-visible]:ring-ring/50"
        >
          <label className="grid cursor-pointer grid-cols-[auto_1fr] items-center gap-x-3 gap-y-3 p-4 has-disabled:cursor-not-allowed">
            {/* The radio and the label share a row, so the radio is centered on the label's capitals. */}
            <RadioGroupItem value={option.value} />
            <span className="trim-y text-sm font-medium">{option.label}</span>
            {option.description && (
              <span className="col-start-2 trim-y text-sm text-muted-foreground">{option.description}</span>
            )}
          </label>
          {/* Full width inside the picked card: the label's padding sits above it. */}
          {option.value === value && option.reveal && (
            <div className="flex flex-col gap-3 px-4 pb-4">{option.reveal}</div>
          )}
        </div>
      ))}
    </RadioGroupPrimitive>
  )
}

export { ChoiceCards }
