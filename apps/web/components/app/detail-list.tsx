import type * as React from "react"

import { cn } from "@/lib/utils"

/** Names and what they're set to or do, side by side. On phones the name goes above. */
export function DetailList({ className, ...props }: React.ComponentProps<"dl">) {
  return (
    <dl
      className={cn(
        "grid gap-x-4 gap-y-1 text-sm sm:grid-cols-[minmax(6rem,max-content)_minmax(0,1fr)] sm:gap-y-4",
        className
      )}
      {...props}
    />
  )
}

export function Detail({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <>
      <dt className="font-medium not-first:max-sm:mt-3">{label}</dt>
      <dd className="min-w-0 text-pretty break-words text-muted-foreground">{children}</dd>
    </>
  )
}
