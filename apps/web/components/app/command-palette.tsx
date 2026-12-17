"use client"

import * as React from "react"
import { useRouter } from "next/navigation"
import { useAuthActions } from "@convex-dev/auth/react"
import { useConvexAuth, useQuery } from "convex/react"
import { useTheme } from "next-themes"
import { api } from "@repo/backend/convex/_generated/api"
import {
  Add01Icon,
  ArrowUpRight01Icon,
  Bookmark02Icon,
  BubbleChatAddIcon,
  Home01Icon,
  Logout01Icon,
  Moon02Icon,
  SearchIcon,
  Settings02Icon,
  ShieldUserIcon,
  Sun03Icon,
} from "@hugeicons/core-free-icons"

import type { NavGroup } from "@/components/app/app-shell"
import { FeedbackDialog } from "@/components/app/feedback-dialog"
import { GuildAvatar } from "@/components/app/guild-avatar"
import type { Mode } from "@/components/app/mode"
import { Button } from "@/components/ui/button"
import {
  Command,
  CommandDialog,
  CommandEmpty,
  CommandGroup,
  CommandInput,
  CommandItem,
  CommandList,
  CommandShortcut,
} from "@/components/ui/command"
import { Icon } from "@/components/ui/icon"
import { Kbd, KbdGroup } from "@/components/ui/kbd"
import { SidebarMenuButton } from "@/components/ui/sidebar"
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip"
import { cn } from "@/lib/utils"
import { newHref } from "@/lib/open-from-url"

type IconType = React.ComponentProps<typeof Icon>["icon"]

/** Opens the palette. Null outside one, so a SearchButton there renders nothing. */
const OpenPalette = React.createContext<(() => void) | null>(null)

/** In the palette, the sidebar's "Server" group sits next to "Your servers", so it says which server. */
const PALETTE_HEADINGS: Record<string, string> = { Server: "This server" }

/**
 * Search and jump anywhere with Ctrl K (⌘K on a Mac), or a SearchButton inside
 * it (in the sidebar, or the top bar where there's no sidebar). It lists only what this person can open: this area's pages
 * (the same ones as the sidebar), the "New …" actions when managing a server,
 * their servers (Manage only where they can manage, Server Hub only where it's
 * open to them), and their own pages. Signed out it's just this page's links.
 */
export function CommandPalette({
  mode,
  guildId,
  groups,
  children,
}: {
  mode: Mode | "staff"
  guildId?: string
  groups: NavGroup[]
  children: React.ReactNode
}) {
  const router = useRouter()
  const { isAuthenticated } = useConvexAuth()
  const { signOut } = useAuthActions()
  const { resolvedTheme, setTheme } = useTheme()
  const [open, setOpen] = React.useState(false)
  const [feedbackOpen, setFeedbackOpen] = React.useState(false)

  // Only ask for the lists once it's been opened, so pages don't pay for it up front.
  const [wanted, setWanted] = React.useState(false)
  if (open && !wanted) setWanted(true)
  const servers = useQuery(api.access.myServers, isAuthenticated && wanted ? {} : "skip")
  const staff = useQuery(api.staff.status, isAuthenticated && wanted ? {} : "skip")

  React.useEffect(() => {
    function onKeyDown(event: KeyboardEvent) {
      if (event.key.toLowerCase() === "k" && (event.metaKey || event.ctrlKey) && !event.altKey && !event.shiftKey) {
        event.preventDefault()
        setOpen((o) => !o)
      }
    }
    window.addEventListener("keydown", onKeyDown)
    return () => window.removeEventListener("keydown", onKeyDown)
  }, [])

  /** Close, then do it. */
  const run = (action: () => void) => () => {
    setOpen(false)
    action()
  }
  const go = (href: string, newTab?: boolean) =>
    run(() => (newTab ? window.open(href, "_blank", "noopener") : router.push(href)))

  // The sidebar's links come first; later groups skip anything already listed.
  const listed = new Set(groups.flatMap((g) => g.items.map((i) => i.href)))
  const unlisted = <T extends { href: string }>(items: T[]) => items.filter((i) => !listed.has(i.href))

  const base = guildId ? `/g/${guildId}` : null
  const create =
    mode === "manage" && base
      ? [
          { href: newHref(`${base}/trackers`), label: "New tracker" },
          { href: newHref(`${base}/streams`), label: "New live alert" },
          { href: newHref(`${base}/summaries`), label: "New summary" },
        ]
      : []

  // Each server's own avatar, so they're easy to tell apart. Favorites come first (myServers sorts them).
  const serverItems = (servers ?? []).flatMap((s) => [
    ...(s.canManage ? [{ href: `/g/${s.guildId}`, label: `Manage ${s.name}`, server: s }] : []),
    ...(s.hubOpen ? [{ href: `/hub/${s.guildId}`, label: `${s.name} Server Hub`, server: s }] : []),
  ])

  const yours: { href: string; label: string; icon: IconType }[] = isAuthenticated
    ? [
        { href: "/me", label: "Home", icon: Home01Icon },
        { href: "/me/saved", label: "Saved", icon: Bookmark02Icon },
        { href: "/me/settings", label: "Settings", icon: Settings02Icon },
        ...(staff ? [{ href: "/staff", label: "Otto staff", icon: ShieldUserIcon }] : []),
      ]
    : []
  const dark = resolvedTheme === "dark"
  const openPalette = React.useCallback(() => setOpen(true), [])

  return (
    <>
      <OpenPalette.Provider value={openPalette}>{children}</OpenPalette.Provider>

      <CommandDialog
        open={open}
        onOpenChange={setOpen}
        title="Search"
        description="Jump to a page or server, or start something new."
        className="sm:max-w-lg"
      >
        <Command>
          <CommandInput placeholder="Search pages, servers and actions" />
          <CommandList className="max-h-[min(24rem,60svh)]">
            <CommandEmpty>Nothing matches that.</CommandEmpty>

            {groups.map((group, i) => (
              <CommandGroup
                key={group.label ?? i}
                heading={group.label ? (PALETTE_HEADINGS[group.label] ?? group.label) : "Pages"}
              >
                {group.items.map((item) => (
                  <CommandItem
                    key={item.href}
                    value={`${group.label ?? ""} ${item.label}`}
                    onSelect={go(item.href, item.newTab)}
                  >
                    <Icon icon={item.icon} />
                    {item.label}
                    {item.newTab && <Icon icon={ArrowUpRight01Icon} className="ms-auto text-muted-foreground" />}
                  </CommandItem>
                ))}
              </CommandGroup>
            ))}

            {create.length > 0 && (
              <CommandGroup heading="Create">
                {create.map((item) => (
                  <CommandItem key={item.href} onSelect={go(item.href)}>
                    <Icon icon={Add01Icon} />
                    {item.label}
                  </CommandItem>
                ))}
              </CommandGroup>
            )}

            {unlisted(serverItems).length > 0 && (
              <CommandGroup heading="Your servers">
                {unlisted(serverItems).map((item) => (
                  <CommandItem key={item.href} onSelect={go(item.href)}>
                    <GuildAvatar
                      name={item.server.name}
                      iconUrl={item.server.iconUrl}
                      className="size-4"
                      fallbackClassName="text-[0.5rem]"
                    />
                    <span className="truncate">{item.label}</span>
                  </CommandItem>
                ))}
              </CommandGroup>
            )}

            <CommandGroup heading={isAuthenticated ? "You" : "Appearance"}>
              {unlisted(yours).map((item) => (
                <CommandItem key={item.href} value={`your ${item.label}`} onSelect={go(item.href)}>
                  <Icon icon={item.icon} />
                  {item.label}
                </CommandItem>
              ))}
              <CommandItem onSelect={run(() => setTheme(dark ? "light" : "dark"))}>
                <Icon icon={dark ? Sun03Icon : Moon02Icon} />
                {dark ? "Switch to light mode" : "Switch to dark mode"}
                <CommandShortcut>
                  <Kbd>D</Kbd>
                </CommandShortcut>
              </CommandItem>
              {isAuthenticated && (
                <>
                  <CommandItem onSelect={run(() => setFeedbackOpen(true))}>
                    <Icon icon={BubbleChatAddIcon} />
                    Send feedback
                  </CommandItem>
                  <CommandItem
                    onSelect={run(async () => {
                      await signOut()
                      router.push("/")
                    })}
                  >
                    <Icon icon={Logout01Icon} />
                    Sign out
                  </CommandItem>
                </>
              )}
            </CommandGroup>
          </CommandList>
        </Command>
      </CommandDialog>
      {isAuthenticated && <FeedbackDialog open={feedbackOpen} onOpenChange={setFeedbackOpen} />}
    </>
  )
}

/** Whether to show ⌘ instead of Ctrl. False on the server and until mounted, so the first render matches. */
function useIsMac() {
  return React.useSyncExternalStore(
    () => () => {},
    () => /Mac|iPhone|iPad/.test(navigator.platform || navigator.userAgent),
    () => false
  )
}

/**
 * Opens the palette from inside a CommandPalette. "sidebar" sits under the
 * server switcher; "bar" is for top bars on pages without a sidebar, and
 * shrinks to an icon on phones.
 */
export function SearchButton({ variant, className }: { variant: "sidebar" | "bar"; className?: string }) {
  const open = React.useContext(OpenPalette)
  const mac = useIsMac()
  if (!open) return null
  const keys = (
    <KbdGroup className={cn("ms-auto", variant === "bar" && "ms-2 max-sm:hidden")}>
      <Kbd>{mac ? "⌘" : "Ctrl"}</Kbd>
      <Kbd>K</Kbd>
    </KbdGroup>
  )

  if (variant === "sidebar") {
    return (
      <SidebarMenuButton variant="outline" onClick={open} className={cn("text-muted-foreground", className)}>
        <Icon icon={SearchIcon} />
        <span>Search</span>
        {keys}
      </SidebarMenuButton>
    )
  }

  return (
    <Tooltip>
      <TooltipTrigger
        render={
          <Button
            variant="outline"
            size="sm"
            aria-label="Search"
            className={cn("max-sm:size-8 max-sm:border-transparent max-sm:px-0", className)}
            onClick={open}
          />
        }
      >
        <Icon icon={SearchIcon} data-icon="inline-start" className="max-sm:m-0" />
        <span className="max-sm:hidden">Search</span>
        {keys}
      </TooltipTrigger>
      <TooltipContent className="sm:hidden">Search</TooltipContent>
    </Tooltip>
  )
}
