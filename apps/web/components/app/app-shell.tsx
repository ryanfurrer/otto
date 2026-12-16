"use client"

import * as React from "react"
import Image from "next/image"
import Link from "next/link"
import { usePathname } from "next/navigation"
import { useConvexAuth } from "convex/react"
import { Icon } from "@/components/ui/icon"
import { ArrowUpRight01Icon } from "@hugeicons/core-free-icons"

import { useMode, type Mode } from "@/components/app/mode"
import { ModeTabs } from "@/components/app/mode-tabs"
import { SignInMenu } from "@/components/app/sign-in-menu"
import { UserMenu } from "@/components/app/user-menu"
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
import { cn } from "@/lib/utils"

export type NavItem = {
  href: string
  label: string
  icon: React.ComponentProps<typeof Icon>["icon"]
  /** Opens in a new tab, with ↗ after the label. */
  newTab?: boolean
}
export type NavGroup = { label: string | null; items: NavItem[] }

/**
 * The frame every dashboard page shares: the sidebar (Admin / Member tabs and
 * the server switcher on top, the page's links, Otto's logo at the bottom
 * linking home) and the top bar (page title, account). `mode` sets the colors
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
  actions,
  children,
}: {
  /** "staff" is the Otto staff area: tinted, and neither tab is on. */
  mode: Mode | "staff"
  guildId?: string
  switcher: React.ReactNode
  groups: NavGroup[]
  /** The href of the nav item for this page. */
  active?: string
  title: string
  /** Extra buttons in the top bar, before the account menu. */
  actions?: React.ReactNode
  children: React.ReactNode
}) {
  useMode(mode)
  const { isAuthenticated, isLoading } = useConvexAuth()

  return (
    <div
      data-mode={mode === "member" ? "member" : undefined}
      data-staff={mode === "staff" ? "" : undefined}
      className="contents"
    >
      <SidebarProvider>
        <AppSidebar
          tabs={<ModeTabs mode={mode === "staff" ? null : mode} guildId={guildId} />}
          switcher={switcher}
          groups={groups}
          active={active}
        />
        <SidebarInset>
          <header
            className={cn(
              "flex h-14 shrink-0 items-center gap-2 border-b px-4",
              mode === "staff" && "bg-(--staff-bar)",
            )}
          >
            <SidebarTrigger />
            <h1 className="truncate text-sm font-medium">{title}</h1>
            <div className="ms-auto flex items-center gap-2">
              {actions}
              {isAuthenticated ? <UserMenu /> : !isLoading && <SignInMenu here />}
            </div>
          </header>
          <main className="flex flex-1 flex-col gap-6 p-4 md:p-6">{children}</main>
        </SidebarInset>
      </SidebarProvider>
    </div>
  )
}

function AppSidebar({
  tabs,
  switcher,
  groups,
  active,
}: {
  tabs?: React.ReactNode
  switcher: React.ReactNode
  groups: NavGroup[]
  active?: string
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
        <Link href="/" aria-label={`${SITE.name} home`} className="w-fit p-1">
          <Image src={BRAND.logo} alt="" width={32} height={32} />
        </Link>
      </SidebarFooter>
    </Sidebar>
  )
}
