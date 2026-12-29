"use client"

import * as React from "react"
import Link from "next/link"
import { useParams, usePathname } from "next/navigation"
import { useAction, useConvexAuth, useMutation, useQuery } from "convex/react"
import { api } from "@repo/backend/convex/_generated/api"
import {
  Clock01Icon,
  DashboardSquare01Icon,
  LiveStreaming01Icon,
  RankingIcon,
  Settings01Icon,
  Shield01Icon,
  TallyFiveIcon,
  AiMagicIcon,
  Globe02Icon,
  Message01Icon,
} from "@hugeicons/core-free-icons"

import { AppShell, type NavGroup } from "@/components/app/app-shell"
import { ASK_OTTO_ICON, AskOttoLink } from "@/components/app/ask-otto/ask-otto-link"
import { GuildProvider } from "@/components/app/guild-context"
import { PermissionNotice } from "@/components/app/permission-notice"
import { ServerSwitcher } from "@/components/app/server-switcher"
import { SignInCard } from "@/components/app/sign-in-card"
import { Button } from "@/components/ui/button"
import { Empty, EmptyContent, EmptyDescription, EmptyHeader, EmptyTitle } from "@/components/ui/empty"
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
    items: [
      { href: "/ask", label: "Ask Otto", icon: ASK_OTTO_ICON },
      { href: "", label: "Overview", icon: DashboardSquare01Icon },
    ],
  },
  {
    label: "Community",
    items: [
      { href: "/leaderboards", label: "Leaderboards", icon: RankingIcon },
      { href: "/trackers", label: "Trackers", icon: TallyFiveIcon },
      { href: "/streams", label: "Live alerts", icon: LiveStreaming01Icon },
      { href: "/summaries", label: "Summaries", icon: AiMagicIcon },
      { href: "/replies", label: "Saved replies", icon: Message01Icon },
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
const OVERVIEW = NAV.find((n) => n.href === "")!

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
            <EmptyTitle>{"error" in access ? "Couldn't open this server" : "No access"}</EmptyTitle>
            <EmptyDescription>
              {"error" in access
                ? access.error
                : "You need Manage Server, Administrator or a bot manager role to manage Otto here. Ask the server owner or an admin."}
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
      <ManageShell guildId={guildId}>{children}</ManageShell>
    </GuildProvider>
  )
}

/** The nav item a path belongs to, including pages inside it (like one tracker's page). */
function navFor(pathname: string, base: string) {
  return (
    NAV.find((n) => pathname === base + n.href) ??
    NAV.filter((n) => n.href && pathname.startsWith(`${base + n.href}/`)).sort(
      (a, b) => b.href.length - a.href.length
    )[0] ??
    OVERVIEW
  )
}

function ManageShell({ guildId, children }: { guildId: string; children: React.ReactNode }) {
  const pathname = usePathname()
  const settings = useQuery(api.guilds.getSettings, { guildId })
  const setLastGuild = useMutation(api.member.setLastGuild)
  // Admin mode opens on the server they last managed.
  React.useEffect(() => {
    setLastGuild({ guildId }).catch(() => {})
  }, [guildId, setLastGuild])
  const base = `/g/${guildId}`
  const current = navFor(pathname, base)
  const groups: NavGroup[] = NAV_GROUPS.map((group) => ({
    label: group.label,
    items: [
      ...group.items.map((item) => ({ ...item, href: base + item.href })),
      // The server's public page, opened in a new tab so the dashboard stays put.
      ...(group.label === "Community"
        ? [{ href: `/hub/${guildId}`, label: "Server Hub", icon: Globe02Icon, newTab: true }]
        : []),
    ],
  }))

  return (
    <AppShell
      mode="manage"
      guildId={guildId}
      place={settings?.name}
      switcher={
        <ServerSwitcher
          mode="manage"
          guildId={guildId}
          current={settings ? { name: settings.name, iconUrl: settings.iconUrl } : null}
        />
      }
      groups={groups}
      active={base + current.href}
      title={current.label}
    >
      <title>{settings ? `${current.label} for ${settings.name}` : current.label}</title>
      {/* Ask Otto shows its own, which also covers the permissions only it needs. */}
      {current.href !== "/ask" && <PermissionNotice className="max-w-3xl" />}
      {children}
      <AskOttoLink guildId={guildId} />
    </AppShell>
  )
}
