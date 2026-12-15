"use client"

import * as React from "react"
import Link from "next/link"
import { useParams, usePathname } from "next/navigation"
import { useAction, useConvexAuth, useQuery } from "convex/react"
import { api } from "@repo/backend/convex/_generated/api"
import { Icon } from "@/components/ui/icon"
import {
  Clock01Icon,
  DashboardSquare01Icon,
  LiveStreaming01Icon,
  RankingIcon,
  Settings01Icon,
  Shield01Icon,
  TallyFiveIcon,
  AiMagicIcon,
} from "@hugeicons/core-free-icons"

import { GuildProvider } from "@/components/app/guild-context"
import { ServerSwitcher } from "@/components/app/server-switcher"
import { SignInCard } from "@/components/app/sign-in-card"
import { UserMenu } from "@/components/app/user-menu"
import { Button } from "@/components/ui/button"
import {
  Empty,
  EmptyContent,
  EmptyDescription,
  EmptyHeader,
  EmptyTitle,
} from "@/components/ui/empty"
import {
  Sidebar,
  SidebarContent,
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
import { Spinner } from "@/components/ui/spinner"
import { errorMessage } from "@/lib/errors"

/**
 * Trackers (what gets counted, a tally) and Leaderboards (who's winning, a
 * ranking) are related but separate jobs, so they get distinct icons and each
 * page links to the other.
 */
const NAV_GROUPS = [
  {
    label: null,
    items: [{ href: "", label: "Overview", icon: DashboardSquare01Icon }],
  },
  {
    label: "Community",
    items: [
      { href: "/leaderboards", label: "Leaderboards", icon: RankingIcon },
      { href: "/trackers", label: "Trackers", icon: TallyFiveIcon },
      { href: "/streams", label: "Live alerts", icon: LiveStreaming01Icon },
      { href: "/summaries", label: "Summaries", icon: AiMagicIcon },
    ],
  },
  {
    label: "Server",
    items: [
      { href: "/settings", label: "Settings", icon: Settings01Icon },
      { href: "/access", label: "Access", icon: Shield01Icon },
      { href: "/audit", label: "Audit log", icon: Clock01Icon },
    ],
  },
]
const NAV = NAV_GROUPS.flatMap((g) => g.items)

/** Re-check access with Discord this often while the page stays open. */
const RECHECK_MS = 60 * 60 * 1000

type Access = { canManage: boolean; isAdmin: boolean } | { error: string }

export default function GuildLayout({ children }: { children: React.ReactNode }) {
  const { guildId } = useParams<{ guildId: string }>()
  const { isLoading, isAuthenticated } = useConvexAuth()
  const refreshGuild = useAction(api.access.refreshGuild)
  const [access, setAccess] = React.useState<Access | null>(null)

  React.useEffect(() => {
    if (!isAuthenticated) return
    let cancelled = false
    const check = () =>
      refreshGuild({ guildId })
        .then((a) => !cancelled && setAccess(a))
        .catch((e) => !cancelled && setAccess({ error: errorMessage(e) }))
    check()
    const timer = setInterval(check, RECHECK_MS)
    return () => {
      cancelled = true
      clearInterval(timer)
    }
  }, [isAuthenticated, guildId, refreshGuild])

  if (isLoading || (isAuthenticated && access === null)) {
    return (
      <div className="flex min-h-svh items-center justify-center">
        <title>Server dashboard</title>
        <Spinner />
      </div>
    )
  }
  if (!isAuthenticated) {
    return (
      <div className="flex min-h-svh items-center justify-center px-4">
        <title>Server dashboard</title>
        <SignInCard title="Sign in to manage this server" />
      </div>
    )
  }
  if (access && ("error" in access || !access.canManage)) {
    return (
      <div className="flex min-h-svh items-center justify-center px-4">
        <title>Server dashboard</title>
        <Empty>
          <EmptyHeader>
            <EmptyTitle>No access</EmptyTitle>
            <EmptyDescription>
              {"error" in access
                ? access.error
                : "Only the server owner, members with Manage Server, and bot manager roles can manage the bot here."}
            </EmptyDescription>
          </EmptyHeader>
          <EmptyContent>
            <Button variant="outline" render={<Link href="/servers" />}>
              Back to your servers
            </Button>
          </EmptyContent>
        </Empty>
      </div>
    )
  }

  return (
    <GuildProvider guildId={guildId} isAdmin={access !== null && "isAdmin" in access && access.isAdmin}>
      <SidebarProvider>
        <GuildSidebar guildId={guildId} />
        <SidebarInset>
          <header className="flex h-14 shrink-0 items-center gap-2 border-b px-4">
            <SidebarTrigger />
            <PageTitle guildId={guildId} />
            <div className="ms-auto">
              <UserMenu />
            </div>
          </header>
          <main className="flex flex-1 flex-col gap-6 p-4 md:p-6">{children}</main>
        </SidebarInset>
      </SidebarProvider>
    </GuildProvider>
  )
}

/** The nav item a path belongs to, including pages inside it (like one tracker's page). */
function navFor(pathname: string, base: string) {
  return (
    NAV.find((n) => pathname === base + n.href) ??
    NAV.filter((n) => n.href && pathname.startsWith(`${base + n.href}/`)).sort((a, b) => b.href.length - a.href.length)[0] ??
    NAV[0]
  )
}

function PageTitle({ guildId }: { guildId: string }) {
  const pathname = usePathname()
  const settings = useQuery(api.guilds.getSettings, { guildId })
  const base = `/g/${guildId}`
  const current = navFor(pathname, base)
  return (
    <>
      <title>{settings ? `${current.label} for ${settings.name}` : current.label}</title>
      <h1 className="truncate text-sm font-medium">{current.label}</h1>
    </>
  )
}

function GuildSidebar({ guildId }: { guildId: string }) {
  const pathname = usePathname()
  const base = `/g/${guildId}`
  const { setOpenMobile } = useSidebar()
  // On phones the sidebar is a sheet over the page; close it once a link opens a page.
  React.useEffect(() => setOpenMobile(false), [pathname, setOpenMobile])

  return (
    <Sidebar>
      <SidebarHeader>
        <SidebarMenu>
          <SidebarMenuItem>
            <ServerSwitcher guildId={guildId} />
          </SidebarMenuItem>
        </SidebarMenu>
      </SidebarHeader>
      <SidebarContent>
        {NAV_GROUPS.map((group, i) => (
          <SidebarGroup key={group.label ?? i}>
            {group.label && <SidebarGroupLabel>{group.label}</SidebarGroupLabel>}
            <SidebarGroupContent>
              <SidebarMenu>
                {group.items.map((item) => (
                  <SidebarMenuItem key={item.label}>
                    <SidebarMenuButton
                      isActive={navFor(pathname, base) === item}
                      render={<Link href={base + item.href} />}
                    >
                      <Icon icon={item.icon} />
                      <span>{item.label}</span>
                    </SidebarMenuButton>
                  </SidebarMenuItem>
                ))}
              </SidebarMenu>
            </SidebarGroupContent>
          </SidebarGroup>
        ))}
      </SidebarContent>
    </Sidebar>
  )
}
