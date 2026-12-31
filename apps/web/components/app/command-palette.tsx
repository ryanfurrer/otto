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
  ShieldUserIcon,
  Sun03Icon,
  UserSettings01Icon,
} from "@hugeicons/core-free-icons"

import type { NavGroup } from "@/components/app/app-shell"
import { FeedbackDialog } from "@/components/app/feedback-dialog"
import { GuildAvatar } from "@/components/app/guild-avatar"
import type { Area } from "@/components/app/mode"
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
import { track } from "@/lib/analytics"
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
  mode: Area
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
          { href: `${base}/trackers/new`, label: "New tracker" },
          { href: newHref(`${base}/trackers`), label: "New matchup" },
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
        { href: "/account", label: "Account settings", icon: UserSettings01Icon },
        ...(staff ? [{ href: "/staff", label: "Otto staff", icon: ShieldUserIcon }] : []),
      ]
    : []
  const dark = resolvedTheme === "dark"
  const openPalette = React.useCallback(() => setOpen(true), [])

  const icon = (glyph: IconType) => <Icon icon={glyph} />
  const paletteGroups: PaletteGroup[] = [
    ...groups.map((group) => ({
      value: group.label ? (PALETTE_HEADINGS[group.label] ?? group.label) : "Pages",
      items: group.items.map((item) => ({
        id: item.href,
        label: item.label,
        search: `${group.label ?? ""} ${item.label}`,
        icon: icon(item.icon),
        trailing: item.newTab && <Icon icon={ArrowUpRight01Icon} className="ms-auto text-muted-foreground" />,
        onSelect: go(item.href, item.newTab),
      })),
    })),
    {
      value: "Create",
      items: create.map((item) => ({
        id: item.href,
        label: item.label,
        search: item.label,
        icon: icon(Add01Icon),
        onSelect: go(item.href),
      })),
    },
    {
      value: "Your servers",
      items: unlisted(serverItems).map((item) => ({
        id: item.href,
        label: item.label,
        search: item.label,
        icon: (
          <GuildAvatar
            name={item.server.name}
            iconUrl={item.server.iconUrl}
            className="size-4"
            fallbackClassName="text-[0.5rem]"
          />
        ),
        onSelect: go(item.href),
      })),
    },
    {
      value: isAuthenticated ? "Account" : "Appearance",
      items: [
        ...unlisted(yours).map((item) => ({
          id: item.href,
          label: item.label,
          search: `your ${item.label}`,
          icon: icon(item.icon),
          onSelect: go(item.href),
        })),
        {
          id: "theme",
          label: dark ? "Switch to light mode" : "Switch to dark mode",
          search: "theme appearance dark light mode",
          icon: icon(dark ? Sun03Icon : Moon02Icon),
          trailing: (
            <CommandShortcut>
              <Kbd>D</Kbd>
            </CommandShortcut>
          ),
          onSelect: run(() => setTheme(dark ? "light" : "dark")),
        },
        ...(isAuthenticated
          ? [
              {
                id: "feedback",
                label: "Send feedback",
                search: "send feedback idea bug",
                icon: icon(BubbleChatAddIcon),
                onSelect: run(() => setFeedbackOpen(true)),
              },
              {
                id: "sign-out",
                label: "Sign out",
                search: "sign out log out",
                icon: icon(Logout01Icon),
                onSelect: run(async () => {
                  await signOut()
                  track("sign_out_completed", { from: "palette" })
                  router.push("/")
                }),
              },
            ]
          : []),
      ],
    },
  ].filter((group) => group.items.length > 0)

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
        <Command items={paletteGroups} itemToStringValue={(item: PaletteItem) => item.search}>
          <CommandInput placeholder="Search pages, servers and actions" />
          <CommandEmpty>No pages, servers or actions match.</CommandEmpty>
          <CommandList className="max-h-[min(24rem,60svh)]">
            {(group: PaletteGroup) => (
              <CommandGroup key={group.value} heading={group.value} items={group.items}>
                {(item: PaletteItem) => (
                  <CommandItem
                    key={item.id}
                    value={item}
                    onClick={() => {
                      track("command_palette_used", { group: group.value })
                      item.onSelect()
                    }}
                  >
                    {item.icon}
                    <span className="truncate">{item.label}</span>
                    {item.trailing}
                  </CommandItem>
                )}
              </CommandGroup>
            )}
          </CommandList>
        </Command>
      </CommandDialog>
      {isAuthenticated && <FeedbackDialog open={feedbackOpen} onOpenChange={setFeedbackOpen} />}
    </>
  )
}

type PaletteItem = {
  id: string
  label: string
  /** What typing matches against. */
  search: string
  icon: React.ReactNode
  trailing?: React.ReactNode
  onSelect: () => void
}
type PaletteGroup = { value: string; items: PaletteItem[] }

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
 * server switcher; "icon" is for top bars (pages without a sidebar, and the
 * app shell when its sidebar is out of view).
 */
export function SearchButton({ variant, className }: { variant: "sidebar" | "icon"; className?: string }) {
  const open = React.useContext(OpenPalette)
  const mac = useIsMac()
  if (!open) return null

  if (variant === "sidebar") {
    return (
      <SidebarMenuButton variant="outline" onClick={open} className={cn("text-muted-foreground", className)}>
        <Icon icon={SearchIcon} />
        <span>Search</span>
        <KbdGroup className="ms-auto">
          <Kbd>{mac ? "⌘" : "Ctrl"}</Kbd>
          <Kbd>K</Kbd>
        </KbdGroup>
      </SidebarMenuButton>
    )
  }

  return (
    <Tooltip>
      <TooltipTrigger
        render={<Button variant="ghost" size="icon" aria-label="Search" className={className} onClick={open} />}
      >
        <Icon icon={SearchIcon} />
      </TooltipTrigger>
      <TooltipContent>Search</TooltipContent>
    </Tooltip>
  )
}
