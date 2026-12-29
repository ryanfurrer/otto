"use client"

import { Tabs as TabsPrimitive } from "@base-ui/react/tabs"
import { cva, type VariantProps } from "class-variance-authority"
import { cn } from "cn"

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
  "group/tabs-list inline-flex w-fit items-center justify-center rounded-2xl p-[3px] text-muted-foreground group-data-horizontal/tabs:h-8 group-data-vertical/tabs:h-fit group-data-vertical/tabs:flex-col group-data-vertical/tabs:p-1 data-[variant=line]:rounded-none",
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
  ...props
}: TabsPrimitive.List.Props & VariantProps<typeof tabsListVariants>) {
  return (
    <TabsPrimitive.List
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
        "relative inline-flex h-[calc(100%-1px)] flex-1 items-center justify-center gap-1.5 rounded-2xl border border-transparent px-1.5 py-0.5 text-sm font-medium whitespace-nowrap text-muted-foreground transition-all group-data-vertical/tabs:w-full group-data-vertical/tabs:justify-start group-data-vertical/tabs:px-3 group-data-vertical/tabs:py-0.5 hover:text-foreground focus-visible:border-ring focus-visible:ring-[3px] focus-visible:ring-ring/50 focus-visible:outline-1 focus-visible:outline-ring disabled:pointer-events-none aria-disabled:pointer-events-none unavailable:text-muted-foreground/60 unavailable:data-active:text-muted-foreground [&_svg]:pointer-events-none [&_svg]:shrink-0 [&_svg:not([class*='size-'])]:size-4",
        "group-data-[variant=line]/tabs-list:bg-transparent group-data-[variant=line]/tabs-list:data-active:border-transparent group-data-[variant=line]/tabs-list:data-active:bg-transparent group-data-[variant=line]/tabs-list:data-active:shadow-none dark:group-data-[variant=line]/tabs-list:data-active:bg-transparent",
        // Light: the picked tab is raised, the page color with a border and a small shadow. Dark: it's the muted
        // color sitting in the pressed-in track.
        "data-active:border-border data-active:bg-background data-active:text-foreground data-active:shadow-xs dark:data-active:border-transparent dark:data-active:bg-muted dark:data-active:shadow-none",
        // In a dialog, popover or sheet the track is the surface's color, close to muted, so the picked tab is lighter.
        "dark:in-data-[slot=alert-dialog-content]:data-active:bg-[color-mix(in_oklch,var(--muted),var(--foreground)_10%)] dark:in-data-[slot=dialog-content]:data-active:bg-[color-mix(in_oklch,var(--muted),var(--foreground)_10%)] dark:in-data-[slot=popover-content]:data-active:bg-[color-mix(in_oklch,var(--muted),var(--foreground)_10%)] dark:in-data-[slot=sheet-content]:data-active:bg-[color-mix(in_oklch,var(--muted),var(--foreground)_10%)]",
        "after:absolute after:bg-foreground after:opacity-0 after:transition-opacity group-data-horizontal/tabs:after:inset-x-0 group-data-horizontal/tabs:after:bottom-[-5px] group-data-horizontal/tabs:after:h-0.5 group-data-vertical/tabs:after:inset-y-0 group-data-vertical/tabs:after:-end-1 group-data-vertical/tabs:after:w-0.5 group-data-[variant=line]/tabs-list:data-active:after:opacity-100",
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
