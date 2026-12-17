"use client"

import * as React from "react"
import { Autocomplete } from "@base-ui/react/autocomplete"
import { cn } from "cn"

import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog"
import { InputGroup, InputGroupAddon } from "@/components/ui/input-group"
import { Icon } from "@/components/ui/icon"
import { SearchIcon } from "@hugeicons/core-free-icons"

/**
 * A filterable list of actions, built on Base UI's Autocomplete (the shape of
 * its command palette example) instead of cmdk, so the app has one primitives
 * library. Pass the items as `items` (groups with an `items` array each) and
 * render them through CommandList's function child.
 */
function Command<Item, Group extends { items: readonly Item[] }>({
  items,
  itemToStringValue,
  className,
  children,
}: {
  /** The groups, each with its `items`. */
  items: readonly Group[]
  /** The text typing is matched against. */
  itemToStringValue: (item: Item) => string
  className?: string
  children: React.ReactNode
}) {
  return (
    <Autocomplete.Root
      open
      inline
      autoHighlight="always"
      keepHighlight
      items={items}
      itemToStringValue={itemToStringValue}
    >
      <div
        data-slot="command"
        className={cn(
          "flex size-full flex-col overflow-hidden rounded-3xl bg-popover p-1 text-popover-foreground",
          className
        )}
      >
        {children}
      </div>
    </Autocomplete.Root>
  )
}

function CommandDialog({
  title = "Command Palette",
  description = "Search for a command to run...",
  children,
  className,
  showCloseButton = false,
  ...props
}: Omit<React.ComponentProps<typeof Dialog>, "children"> & {
  title?: string
  description?: string
  className?: string
  showCloseButton?: boolean
  children: React.ReactNode
}) {
  return (
    <Dialog {...props}>
      <DialogContent
        className={cn("top-1/3 translate-y-0 overflow-hidden rounded-3xl! p-0", className)}
        showCloseButton={showCloseButton}
      >
        {/* Inside the popup, so the dialog is named by its title. */}
        <DialogHeader className="sr-only">
          <DialogTitle>{title}</DialogTitle>
          <DialogDescription>{description}</DialogDescription>
        </DialogHeader>
        {children}
      </DialogContent>
    </Dialog>
  )
}

function CommandInput({ className, ...props }: Autocomplete.Input.Props) {
  return (
    <div data-slot="command-input-wrapper" className="p-1 pb-0">
      <InputGroup className="h-8! bg-input/50">
        <Autocomplete.Input
          data-slot="command-input"
          className={cn("w-full text-sm outline-hidden disabled:cursor-not-allowed disabled:opacity-50", className)}
          {...props}
        />
        <InputGroupAddon>
          <Icon icon={SearchIcon} className="size-4 shrink-0 opacity-50" />
        </InputGroupAddon>
      </InputGroup>
    </div>
  )
}

function CommandList({ className, ...props }: Autocomplete.List.Props) {
  return (
    <Autocomplete.List
      data-slot="command-list"
      className={cn(
        "no-scrollbar max-h-72 scroll-py-1 overflow-x-hidden overflow-y-auto outline-none empty:hidden",
        className
      )}
      {...props}
    />
  )
}

/** Shown when nothing matches. Renders nothing otherwise. */
function CommandEmpty({ className, children, ...props }: Autocomplete.Empty.Props) {
  return (
    <Autocomplete.Empty {...props}>
      <div data-slot="command-empty" className={cn("py-6 text-center text-sm", className)}>
        {children}
      </div>
    </Autocomplete.Empty>
  )
}

/** One group of items, with its heading and the items that still match. */
function CommandGroup<Item>({
  heading,
  items,
  className,
  children,
  ...props
}: Omit<Autocomplete.Group.Props, "items" | "children"> & {
  heading: React.ReactNode
  items: Item[]
  children: (item: Item, index: number) => React.ReactNode
}) {
  return (
    <Autocomplete.Group
      data-slot="command-group"
      items={items}
      className={cn("overflow-hidden p-1 text-foreground", className)}
      {...props}
    >
      <Autocomplete.GroupLabel className="px-2 py-1.5 text-xs font-medium text-muted-foreground">
        {heading}
      </Autocomplete.GroupLabel>
      <Autocomplete.Collection>{children}</Autocomplete.Collection>
    </Autocomplete.Group>
  )
}

function CommandSeparator({ className, ...props }: Autocomplete.Separator.Props) {
  return (
    <Autocomplete.Separator
      data-slot="command-separator"
      className={cn("my-1 h-px bg-border/50", className)}
      {...props}
    />
  )
}

function CommandItem({ className, ...props }: Autocomplete.Item.Props) {
  return (
    <Autocomplete.Item
      data-slot="command-item"
      className={cn(
        "group/command-item relative flex min-h-7 cursor-default items-center gap-2 rounded-xl px-2 py-1.5 text-sm outline-hidden select-none in-data-[slot=dialog-content]:rounded-2xl data-highlighted:bg-accent data-highlighted:text-accent-foreground data-disabled:pointer-events-none data-disabled:text-muted-foreground [&_svg]:pointer-events-none [&_svg]:shrink-0 [&_svg:not([class*='size-'])]:size-4 data-highlighted:*:[svg]:text-accent-foreground",
        className
      )}
      {...props}
    />
  )
}

function CommandShortcut({ className, ...props }: React.ComponentProps<"span">) {
  return (
    <span
      data-slot="command-shortcut"
      className={cn(
        "ms-auto text-xs tracking-widest text-muted-foreground group-data-highlighted/command-item:text-accent-foreground",
        className
      )}
      {...props}
    />
  )
}

export {
  Command,
  CommandDialog,
  CommandInput,
  CommandList,
  CommandEmpty,
  CommandGroup,
  CommandItem,
  CommandShortcut,
  CommandSeparator,
}
