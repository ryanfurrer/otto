"use client"

import type * as React from "react"

import { SECTION_SCROLL_MARGIN } from "@/components/app/section-scroll-margin"
import { Field, FieldContent, FieldDescription, FieldLabel, FieldTitle } from "@/components/ui/field"
import { cn } from "@/lib/utils"

/**
 * One setting that saves the moment it changes: its name and a short sentence, with the control at the end.
 * `below` is for a warning or an action about the current value.
 */
export function SettingRow({
  id,
  controlId,
  title,
  help,
  below,
  control = "switch",
  disabled,
  children,
}: {
  id?: string
  /** The control's id, so its name works as a label. Leave it out for a group of choices with its own label. */
  controlId?: string
  title: string
  help?: React.ReactNode
  below?: React.ReactNode
  /** What `children` is. Choices and pickers go under a help text on phones; pickers share one width. */
  control?: "switch" | "choices" | "picker"
  disabled?: boolean
  children: React.ReactNode
}) {
  const name = controlId ? <FieldLabel htmlFor={controlId}>{title}</FieldLabel> : <FieldTitle>{title}</FieldTitle>
  const description = help && <FieldDescription className="text-pretty!">{help}</FieldDescription>

  return (
    <div id={id} className={cn(id && SECTION_SCROLL_MARGIN)}>
      {description && control !== "switch" ? (
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between sm:gap-6">
          <div className="flex min-w-0 flex-col gap-3">
            {name}
            {description}
          </div>
          <div className={cn("shrink-0", control === "picker" && "w-full sm:w-56")}>{children}</div>
        </div>
      ) : description ? (
        <Field orientation="horizontal" data-disabled={disabled} className="gap-x-6 gap-y-2">
          <FieldContent>
            {name}
            {description}
          </FieldContent>
          {children}
        </Field>
      ) : (
        <Field
          orientation="horizontal"
          data-disabled={disabled}
          className={cn("justify-between gap-6", control === "choices" && "flex-wrap gap-y-2")}
        >
          {name}
          {children}
        </Field>
      )}
      {below && <div className="pt-3">{below}</div>}
    </div>
  )
}
