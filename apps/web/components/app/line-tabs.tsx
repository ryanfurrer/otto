"use client"

import type * as React from "react"

import { ScrollRow } from "@/components/app/scroll-row"
import { TabsList, TabsTrigger } from "@/components/ui/tabs"

export type LineTab = { value: string; label: React.ReactNode }

/**
 * The row of underlined tabs that switches what a page shows. Put it inside `Tabs`, in a box with a bottom
 * border for the underline to sit on. It scrolls sideways when the tabs don't all fit.
 */
export function LineTabsRow({
  tabs,
  value,
  "aria-label": ariaLabel,
}: {
  tabs: readonly LineTab[]
  value: string
  "aria-label": string
}) {
  return (
    <ScrollRow activeKey={value} className="pb-[5px]">
      <TabsList variant="line" aria-label={ariaLabel} className="gap-4 px-0">
        {tabs.map((tab) => (
          <TabsTrigger key={tab.value} value={tab.value} className="flex-none border-x-0 px-0">
            {tab.label}
          </TabsTrigger>
        ))}
      </TabsList>
    </ScrollRow>
  )
}
