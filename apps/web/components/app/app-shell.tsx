"use client"

import * as React from "react"
import { createPortal } from "react-dom"
import Image from "next/image"
import Link from "next/link"
import { usePathname } from "next/navigation"
import { useConvexAuth } from "convex/react"
import { cn } from "@/lib/utils"
import { Icon } from "@/components/ui/icon"
import { ArrowUpRight01Icon, UserSettings01Icon } from "@hugeicons/core-free-icons"

import { BrandMenu } from "@/components/app/brand-menu"
import { CommandPalette, SearchButton } from "@/components/app/command-palette"
import { useMode, type Area } from "@/components/app/mode"
import { ModeTabs } from "@/components/app/mode-tabs"
import { SignInMenu } from "@/components/app/sign-in-menu"
import { NotificationBell } from "@/components/app/notifications"
import { UserMenu } from "@/components/app/user-menu"
import { useHideOnScroll } from "@/hooks/use-hide-on-scroll"
import { useIsMobile } from "@/hooks/use-mobile"
import { useRememberPlace } from "@/lib/last-place"
import {
  Sidebar,
  SidebarContent,
  SidebarFooter,
  SidebarGroup,
  SidebarGroupContent,
  SidebarGroupLabel,
  SidebarHeader,
  SidebarInset,
  SidebarMenu,
  SidebarMenuButton,
  SidebarMenuItem,
  SidebarProvider,
  SidebarTrigger,
  useSidebar,
} from "@/components/ui/sidebar"
import { BRAND, SITE } from "@/lib/site"

export type NavItem = {
  href: string
  label: string
  icon: React.ComponentProps<typeof Icon>["icon"]
  /** Opens in a new tab, with ↗ after the label. */
  newTab?: boolean
}
export type NavGroup = { label: string | null; items: NavItem[] }

const PageBarSlot = React.createContext<HTMLElement | null>(null)

/**
 * A full-width bar under the top bar, like a page's section tabs. It sticks
 * with the top bar as the page scrolls. Give it its own side padding
 * (`px-4 md:px-6`, the same as the page's) and a bottom border.
 */
export function PageBar({ children }: { children: React.ReactNode }) {
  const slot = React.useContext(PageBarSlot)
  return slot ? createPortal(children, slot) : null
}

/**
 * The frame every dashboard page shares: the sidebar (Admin / Member tabs, the
 * server switcher and Search on top, the page's links, then Account settings
 * and Otto's logo at the bottom) and the top bar (page title, account). `mode` sets the colors
 * and which tab is on; `guildId` is the server the page is about, so switching
 * mode can stay on it.
 */
export function AppShell({
  mode,
  guildId,
  switcher,
  groups,
  active,
  title,
  place,
  footer,
  actions,
  children,
}: {
  /** "staff" and "account" are areas off to the side of the modes: member grays, and no Admin / Member tabs. */
  mode: Area
  guildId?: string
  switcher: React.ReactNode
  groups: NavGroup[]
  /** The href of the nav item for this page. */
  active?: string
  title: string
  /** What to call this area in "Back to …" links elsewhere, like the server's name. Omit to not be remembered. */
  place?: string
  /** The bottom of the sidebar, under Account settings. Defaults to Otto's logo, linking to this mode's home. */
  footer?: React.ReactNode
  /** Extra buttons in the top bar, before the account menu. */
  actions?: React.ReactNode
  children: React.ReactNode
}) {
  useMode(mode)
  useRememberPlace(place)
  const { isAuthenticated, isLoading } = useConvexAuth()
  const [barSlot, setBarSlot] = React.useState<HTMLDivElement | null>(null)
  // On phones the top bar slides away while you scroll down and comes back when you scroll up. Its height
  // (56px) is how close to the top it always shows.
  const isMobile = useIsMobile()
  const [barHidden, revealBar] = useHideOnScroll(isMobile, 56)
  // The logo goes to the home of the mode you're in, not the landing page. Signed out (a public Server
  // Hub), there's no home of your own, so it goes to the landing page.
  const home =
    mode === "staff"
      ? "/staff"
      : mode === "account"
        ? "/account"
        : mode === "manage"
          ? guildId
            ? `/g/${guildId}`
            : "/servers"
          : isAuthenticated
            ? "/me"
            : "/"

  return (
    <div data-mode={mode === "manage" ? undefined : "member"} className="contents">
      <CommandPalette mode={mode} guildId={guildId} groups={groups}>
        <SidebarProvider>
          <AppSidebar
            tabs={mode === "manage" || mode === "member" ? <ModeTabs mode={mode} guildId={guildId} /> : undefined}
            switcher={switcher}
            groups={groups}
            active={active}
            footer={footer}
            home={home}
            accountLink={isAuthenticated && mode !== "account"}
          />
          <SidebarInset>
            {/* The top bar and any page bar stick together, so the sidebar button, the title and the
                account menu stay in reach. Above the page's own raised bits (a focused toggle is z-10).
                On phones the whole block moves up by the top bar's height while it's hidden, so a page bar
                (section tabs) slides to the top. A transform, so nothing under it moves. */}
            <div
              onFocus={revealBar}
              className={cn(
                "sticky top-0 z-20 bg-background transition-transform duration-200 ease-out motion-reduce:transition-none",
                barHidden && "max-md:-translate-y-14"
              )}
            >
              <header className="flex h-14 shrink-0 items-center gap-2 border-b px-4">
                <SidebarTrigger />
                <h1 className="truncate text-sm font-medium">{title}</h1>
                <div className="ms-auto flex items-center gap-2">
                  {actions}
                  <HeaderSearch />
                  {isAuthenticated && <NotificationBell />}
                  {isAuthenticated ? <UserMenu /> : !isLoading && <SignInMenu here />}
                </div>
              </header>
              <div ref={setBarSlot} />
            </div>
            <main className="flex flex-1 flex-col gap-6 p-4 md:p-6">
              <PageBarSlot.Provider value={barSlot}>{children}</PageBarSlot.Provider>
            </main>
          </SidebarInset>
        </SidebarProvider>
      </CommandPalette>
    </div>
  )
}

function AppSidebar({
  tabs,
  switcher,
  groups,
  active,
  footer,
  home,
  accountLink,
}: {
  tabs?: React.ReactNode
  switcher: React.ReactNode
  groups: NavGroup[]
  active?: string
  footer?: React.ReactNode
  home: string
  /** Show Account settings at the bottom: signed in, and not already in Account settings. */
  accountLink: boolean
}) {
  const pathname = usePathname()
  const { setOpenMobile } = useSidebar()
  // On phones the sidebar is a sheet over the page; close it once a link opens a page.
  React.useEffect(() => setOpenMobile(false), [pathname, setOpenMobile])

  return (
    <Sidebar>
      <SidebarHeader>
        {tabs}
        <SidebarMenu>
          <SidebarMenuItem>{switcher}</SidebarMenuItem>
          <SidebarMenuItem>
            <SearchButton variant="sidebar" />
          </SidebarMenuItem>
        </SidebarMenu>
      </SidebarHeader>
      <SidebarContent>
        {groups.map((group, i) => (
          <SidebarGroup key={group.label ?? i}>
            {group.label && <SidebarGroupLabel className="truncate">{group.label}</SidebarGroupLabel>}
            <SidebarGroupContent>
              <SidebarMenu>
                {group.items.map((item) => (
                  <SidebarMenuItem key={item.href}>
                    <SidebarMenuButton
                      isActive={!item.newTab && item.href === active}
                      render={<Link href={item.href} target={item.newTab ? "_blank" : undefined} />}
                    >
                      <Icon icon={item.icon} />
                      <span>{item.label}</span>
                      {item.newTab && <Icon icon={ArrowUpRight01Icon} className="ms-auto text-muted-foreground" />}
                    </SidebarMenuButton>
                  </SidebarMenuItem>
                ))}
              </SidebarMenu>
            </SidebarGroupContent>
          </SidebarGroup>
        ))}
      </SidebarContent>
      <SidebarFooter>
        {accountLink && (
          <SidebarMenu>
            <SidebarMenuItem>
              <SidebarMenuButton tooltip="Account settings" render={<Link href="/account" />}>
                <Icon icon={UserSettings01Icon} />
                <span>Account settings</span>
              </SidebarMenuButton>
            </SidebarMenuItem>
          </SidebarMenu>
        )}
        {footer ?? (
          <BrandMenu>
            <Link href={home} aria-label={`${SITE.name} home`} className="w-fit p-1">
              <Image src={BRAND.logo} alt="" width={32} height={32} />
            </Link>
          </BrandMenu>
        )}
      </SidebarFooter>
    </Sidebar>
  )
}

/** Search sits in the sidebar. When the sidebar is out of view (phones, or collapsed on desktop), an icon shows here instead. */
function HeaderSearch() {
  const { state } = useSidebar()
  return <SearchButton variant="icon" className={cn(state === "expanded" && "md:hidden")} />
}
