"use client"

import * as React from "react"
import Link from "next/link"
import { useParams, usePathname } from "next/navigation"
import { useAction, useConvexAuth, useQuery } from "convex/react"
import { api } from "@repo/backend/convex/_generated/api"
import { HugeiconsIcon } from "@hugeicons/react"
import {
  ArrowLeft01Icon,
  Award01Icon,
  ChampionIcon,
  Clock01Icon,
  LiveStreaming01Icon,
  Settings01Icon,
  Shield01Icon,
} from "@hugeicons/core-free-icons"

import { GuildAvatar } from "@/components/app/guild-avatar"
import { GuildProvider } from "@/components/app/guild-context"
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
import { Separator } from "@/components/ui/separator"
import {
  Sidebar,
  SidebarContent,
  SidebarFooter,
  SidebarGroup,
  SidebarGroupContent,
  SidebarHeader,
  SidebarInset,
  SidebarMenu,
  SidebarMenuButton,
  SidebarMenuItem,
  SidebarProvider,
  SidebarTrigger,
} from "@/components/ui/sidebar"
import { Spinner } from "@/components/ui/spinner"
import { errorMessage } from "@/lib/errors"

const NAV = [
  { href: "", label: "Settings", icon: Settings01Icon },
  { href: "/trackers", label: "Trackers", icon: Award01Icon },
  { href: "/leaderboards", label: "Leaderboards", icon: ChampionIcon },
  { href: "/streams", label: "Live alerts", icon: LiveStreaming01Icon },
  { href: "/access", label: "Access", icon: Shield01Icon },
  { href: "/audit", label: "Audit log", icon: Clock01Icon },
]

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
            <Separator orientation="vertical" className="h-4" />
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

function PageTitle({ guildId }: { guildId: string }) {
  const pathname = usePathname()
  const settings = useQuery(api.guilds.getSettings, { guildId })
  const base = `/g/${guildId}`
  const current = NAV.find((n) => pathname === base + n.href) ?? NAV[0]
  return (
    <>
      <title>{settings ? `${current.label} for ${settings.name}` : current.label}</title>
      <h1 className="truncate text-sm font-medium">{current.label}</h1>
    </>
  )
}

function GuildSidebar({ guildId }: { guildId: string }) {
  const pathname = usePathname()
  const settings = useQuery(api.guilds.getSettings, { guildId })
  const base = `/g/${guildId}`

  return (
    <Sidebar>
      <SidebarHeader>
        <SidebarMenu>
          <SidebarMenuItem>
            <SidebarMenuButton size="lg" render={<Link href={base} />}>
              <GuildAvatar name={settings?.name ?? "…"} iconUrl={settings?.iconUrl} className="size-8" />
              <span className="truncate font-medium">{settings?.name ?? "Loading…"}</span>
            </SidebarMenuButton>
          </SidebarMenuItem>
        </SidebarMenu>
      </SidebarHeader>
      <SidebarContent>
        <SidebarGroup>
          <SidebarGroupContent>
            <SidebarMenu>
              {NAV.map((item) => (
                <SidebarMenuItem key={item.label}>
                  <SidebarMenuButton
                    isActive={pathname === base + item.href}
                    render={<Link href={base + item.href} />}
                  >
                    <HugeiconsIcon icon={item.icon} />
                    <span>{item.label}</span>
                  </SidebarMenuButton>
                </SidebarMenuItem>
              ))}
            </SidebarMenu>
          </SidebarGroupContent>
        </SidebarGroup>
      </SidebarContent>
      <SidebarFooter>
        <SidebarMenu>
          <SidebarMenuItem>
            <SidebarMenuButton render={<Link href="/servers" />}>
              <HugeiconsIcon icon={ArrowLeft01Icon} />
              <span>All servers</span>
            </SidebarMenuButton>
          </SidebarMenuItem>
        </SidebarMenu>
      </SidebarFooter>
    </Sidebar>
  )
}
