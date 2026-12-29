"use client"

import { Tabs as TabsPrimitive } from "@base-ui/react/tabs"
import { cva, type VariantProps } from "class-variance-authority"
import { cn } from "cn"

import { SELECTION_MARKER } from "@/components/ui/selection-marker"
import { useSlidingSelection } from "@/hooks/use-sliding-selection"

function Tabs({ className, orientation = "horizontal", ...props }: TabsPrimitive.Root.Props) {
  return (
    <TabsPrimitive.Root
      data-slot="tabs"
      data-orientation={orientation}
      className={cn("group/tabs flex gap-2 data-horizontal:flex-col", className)}
      {...props}
    />
  )
}

const tabsListVariants = cva(
  "group/tabs-list isolate inline-flex w-fit items-center justify-center rounded-2xl p-[3px] text-muted-foreground group-data-horizontal/tabs:h-8 group-data-vertical/tabs:h-fit group-data-vertical/tabs:flex-col group-data-vertical/tabs:p-1 data-[variant=line]:rounded-none",
  {
    variants: {
      variant: {
        // Dark mode: the track is the page color with a border, so on a card or in the sidebar it looks pressed in.
        // In a dialog, popover or sheet the page color would look like a hole, so the track takes the surface's color.
        default:
          "bg-muted dark:bg-background dark:inset-ring dark:inset-ring-border dark:in-data-[slot=alert-dialog-content]:bg-transparent dark:in-data-[slot=dialog-content]:bg-transparent dark:in-data-[slot=popover-content]:bg-transparent dark:in-data-[slot=sheet-content]:bg-transparent",
        line: "gap-1 bg-transparent",
      },
    },
    defaultVariants: {
      variant: "default",
    },
  }
)

function TabsList({
  className,
  variant = "default",
  slideAcrossPages,
  ...props
}: TabsPrimitive.List.Props &
  VariantProps<typeof tabsListVariants> & {
    /** A name for tabs that open pages with their own copy of the same tabs, so the marker slides between them. */
    slideAcrossPages?: string
  }) {
  const track = useSlidingSelection<HTMLDivElement>(slideAcrossPages)
  return (
    <TabsPrimitive.List
      ref={track}
      data-slot="tabs-list"
      data-variant={variant}
      className={cn(tabsListVariants({ variant }), className)}
      {...props}
    />
  )
}

function TabsTrigger({ className, ...props }: TabsPrimitive.Tab.Props) {
  return (
    <TabsPrimitive.Tab
      data-slot="tabs-trigger"
      className={cn(
        "inline-flex h-[calc(100%-1px)] flex-1 items-center justify-center gap-1.5 rounded-2xl border border-transparent px-1.5 py-0.5 text-sm font-medium whitespace-nowrap text-muted-foreground transition-colors group-data-vertical/tabs:w-full group-data-vertical/tabs:justify-start group-data-vertical/tabs:px-3 group-data-vertical/tabs:py-0.5 hover:text-foreground focus-visible:border-ring focus-visible:ring-[3px] focus-visible:ring-ring/50 focus-visible:outline-1 focus-visible:outline-ring disabled:pointer-events-none aria-disabled:pointer-events-none data-active:text-foreground unavailable:text-muted-foreground/60 unavailable:data-active:text-muted-foreground [&_svg]:pointer-events-none [&_svg]:shrink-0 [&_svg:not([class*='size-'])]:size-4",
        SELECTION_MARKER,
        // Underlined tabs: the marker is a line under the tab instead of a box behind it.
        "group-data-[variant=line]/tabs-list:before:rounded-none group-data-[variant=line]/tabs-list:before:border-0 group-data-[variant=line]/tabs-list:before:bg-foreground group-data-[variant=line]/tabs-list:before:shadow-none dark:group-data-[variant=line]/tabs-list:before:bg-foreground",
        "group-data-horizontal/tabs:group-data-[variant=line]/tabs-list:before:inset-x-0 group-data-horizontal/tabs:group-data-[variant=line]/tabs-list:before:top-auto group-data-horizontal/tabs:group-data-[variant=line]/tabs-list:before:bottom-[-5px] group-data-horizontal/tabs:group-data-[variant=line]/tabs-list:before:h-0.5",
        "group-data-vertical/tabs:group-data-[variant=line]/tabs-list:before:inset-y-0 group-data-vertical/tabs:group-data-[variant=line]/tabs-list:before:start-auto group-data-vertical/tabs:group-data-[variant=line]/tabs-list:before:-end-1 group-data-vertical/tabs:group-data-[variant=line]/tabs-list:before:w-0.5",
        className
      )}
      {...props}
    />
  )
}

function TabsContent({ className, ...props }: TabsPrimitive.Panel.Props) {
  return (
    <TabsPrimitive.Panel data-slot="tabs-content" className={cn("flex-1 text-sm outline-none", className)} {...props} />
  )
}

export { Tabs, TabsList, TabsTrigger, TabsContent, tabsListVariants }
