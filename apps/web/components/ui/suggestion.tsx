"use client"

import * as React from "react"
import { cn } from "cn"

import { Button } from "@/components/ui/button"

/**
 * AI Elements' Suggestion (https://ui.shadcn.com/docs/ai-elements/base/suggestion):
 * a prompt sent in one click. A row of outline buttons that scrolls sideways
 * when it doesn't fit; add `flex-wrap` to wrap them instead.
 */
function Suggestions({ className, ...props }: React.ComponentProps<"div">) {
  return (
    <div
      data-slot="suggestions"
      className={cn("flex scroll-fade-x no-scrollbar gap-2 overflow-x-auto overscroll-x-contain", className)}
      {...props}
    />
  )
}

function Suggestion({
  suggestion,
  onClick,
  className,
  children,
  ...props
}: Omit<React.ComponentProps<typeof Button>, "onClick"> & {
  suggestion: string
  onClick?: (suggestion: string) => void
}) {
  return (
    <Button
      type="button"
      data-slot="suggestion"
      variant="outline"
      size="sm"
      className={cn("shrink-0", className)}
      onClick={() => onClick?.(suggestion)}
      {...props}
    >
      {children ?? suggestion}
    </Button>
  )
}

export { Suggestions, Suggestion }
