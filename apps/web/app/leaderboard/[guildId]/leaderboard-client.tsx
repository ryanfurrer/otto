"use client"

import * as React from "react"
import Link from "next/link"
import { useParams } from "next/navigation"
import { useAction, useQuery } from "convex/react"
import { useSignInWithDiscord } from "@convex-dev/auth/methods/discord/react"
import { api } from "@repo/backend/convex/_generated/api"
import { Icon } from "@/components/ui/icon"
import { ArrowRight01Icon, LockIcon, Settings01Icon, UserGroupIcon } from "@hugeicons/core-free-icons"

import { BrandLink } from "@/components/app/brand-link"
import { EmojiGlyph } from "@/components/app/emoji"
import { GuildAvatar, UserAvatar } from "@/components/app/guild-avatar"
import { LeaderboardSwitcher } from "@/components/app/leaderboard-switcher"
import { LeaderboardView } from "@/components/app/leaderboard-view"
import { SignInCard } from "@/components/app/sign-in-card"
import { UserMenu } from "@/components/app/user-menu"
import { Button } from "@/components/ui/button"
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card"
import {
  Empty,
  EmptyDescription,
  EmptyHeader,
  EmptyMedia,
  EmptyTitle,
} from "@/components/ui/empty"
import { Skeleton } from "@/components/ui/skeleton"
import { Spinner } from "@/components/ui/spinner"
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table"
import { toast } from "@/components/ui/toast"
import { errorMessage } from "@/lib/errors"
import { PERIODS } from "@/lib/periods"

/**
 * A server's leaderboards on the web. Who can open it follows the server's
 * setting: anyone (public), people in the server after a Discord sign-in
 * (members only), or bot managers (managers only).
 */
export function LeaderboardClient() {
  const { guildId } = useParams<{ guildId: string }>()
  const guild = useQuery(api.leaderboards.leaderboardGuild, { guildId })

  const title =
    guild === undefined
      ? "Leaderboards"
      : guild === null
        ? "Leaderboard not available"
        : guild.name
          ? `${guild.name} leaderboards`
          : "Private leaderboard"

  return (
    <div className="flex min-h-svh flex-col">
      <title>{title}</title>
      <header className="flex h-14 items-center gap-2 border-b px-4">
        {guild?.access === "ok" ? (
          <>
            <BrandLink compact />
            <span className="text-muted-foreground" aria-hidden>
              /
            </span>
            <LeaderboardSwitcher
              guildId={guildId}
              name={guild.name}
              iconUrl={guild.iconUrl}
              canManage={guild.canManage}
            />
          </>
        ) : (
          <BrandLink />
        )}
        <div className="ms-auto flex items-center gap-2">
          {guild?.access === "ok" && guild.canManage && (
            <>
              <Button
                variant="outline"
                size="icon"
                aria-label="Manage server"
                className="sm:hidden"
                render={<Link href={`/g/${guildId}`} />}
              >
                <Icon icon={Settings01Icon} />
              </Button>
              <Button variant="outline" className="max-sm:hidden" render={<Link href={`/g/${guildId}`} />}>
                Manage
                <Icon icon={ArrowRight01Icon} data-icon="inline-end" />
              </Button>
            </>
          )}
          <UserMenu />
        </div>
      </header>
      <main className="mx-auto flex w-full max-w-3xl flex-col gap-6 px-4 py-8">
        {guild === undefined ? (
          <>
            <Skeleton className="h-12 w-64" />
            <Skeleton className="h-96" />
          </>
        ) : guild === null ? (
          <Empty className="border">
            <EmptyHeader>
              <EmptyTitle>Leaderboard not available</EmptyTitle>
              <EmptyDescription>Otto isn&apos;t in this server, or the link is wrong.</EmptyDescription>
            </EmptyHeader>
          </Empty>
        ) : guild.access === "ok" ? (
          <>
            <GuildHeading
              name={guild.name}
              iconUrl={guild.iconUrl}
              description={`Days and weeks follow ${guild.timezone} time`}
            />
            <LeaderboardView guildId={guildId} trackers={guild.trackers} />
            {guild.viewer ? (
              <YourStats guildId={guildId} viewer={guild.viewer} />
            ) : (
              <SignInForStats />
            )}
          </>
        ) : guild.access === "signin" ? (
          <div className="flex flex-col items-center gap-6 pt-8">
            {guild.name && <GuildHeading name={guild.name} iconUrl={guild.iconUrl} />}
            <SignInCard
              title={guild.name ? `Sign in to see ${guild.name}'s leaderboards` : "Sign in to see this leaderboard"}
              description={
                guild.visibility === "members"
                  ? "Only members of this server can see it. Sign in with Discord so Otto can check."
                  : "Only this server's bot managers can see it."
              }
            />
          </div>
        ) : guild.access === "check" ? (
          <MembershipCheck guildId={guildId} />
        ) : (
          <Empty className="border">
            <EmptyHeader>
              <EmptyMedia variant="icon">
                <Icon icon={guild.visibility === "members" ? UserGroupIcon : LockIcon} />
              </EmptyMedia>
              <EmptyTitle>
                {guild.visibility === "members" ? `For ${guild.name} members` : "This leaderboard is private"}
              </EmptyTitle>
              <EmptyDescription>
                {guild.visibility === "members"
                  ? "Your Discord account isn't in this server. Just joined? Check again."
                  : "Only this server's bot managers can see it."}
              </EmptyDescription>
            </EmptyHeader>
            {guild.visibility === "members" && <CheckAgain guildId={guildId} />}
          </Empty>
        )}
      </main>
    </div>
  )
}

function GuildHeading({ name, iconUrl, description }: { name: string; iconUrl?: string; description?: string }) {
  return (
    <div className="flex items-center gap-3 self-start">
      <GuildAvatar name={name} iconUrl={iconUrl} className="size-12" />
      <div className="flex flex-col">
        <h1 className="text-xl font-medium">{name}</h1>
        {description && <p className="text-sm text-muted-foreground">{description}</p>}
      </div>
    </div>
  )
}

/** Signed in, but Otto hasn't checked this server's membership lately. Check once. */
function MembershipCheck({ guildId }: { guildId: string }) {
  const refresh = useAction(api.access.refreshGuild)
  const [error, setError] = React.useState<string | null>(null)
  const started = React.useRef<string | null>(null)

  React.useEffect(() => {
    if (started.current === guildId) return
    started.current = guildId
    // On success the leaderboard query re-runs with the fresh answer.
    refresh({ guildId }).catch((e) => setError(errorMessage(e)))
  }, [guildId, refresh])

  if (error) {
    return (
      <Empty className="border">
        <EmptyHeader>
          <EmptyTitle>Couldn&apos;t check your access</EmptyTitle>
          <EmptyDescription>{error}</EmptyDescription>
        </EmptyHeader>
        <Button variant="outline" onClick={() => window.location.reload()}>
          Try again
        </Button>
      </Empty>
    )
  }
  return (
    <>
      <Skeleton className="h-12 w-64" />
      <Skeleton className="h-96" />
    </>
  )
}

/** Asks Discord again, for someone who joined after Otto last checked. */
function CheckAgain({ guildId }: { guildId: string }) {
  const refresh = useAction(api.access.refreshGuild)
  const [pending, setPending] = React.useState(false)
  return (
    <Button
      variant="outline"
      disabled={pending}
      onClick={async () => {
        setPending(true)
        try {
          const { isMember } = await refresh({ guildId })
          if (!isMember) toast.add({ title: "Still not in this server", type: "error" })
        } catch (error) {
          toast.add({ title: "Couldn't check", description: errorMessage(error), type: "error" })
        } finally {
          setPending(false)
        }
      }}
    >
      {pending && <Spinner data-icon="inline-start" />}
      Check again
    </Button>
  )
}

/** The signed-in member's own counts. Checks membership first if it's unknown. */
function YourStats({
  guildId,
  viewer,
}: {
  guildId: string
  viewer: { discordId: string; isMember: boolean | null }
}) {
  const refresh = useAction(api.access.refreshGuild)
  const checked = React.useRef(false)
  React.useEffect(() => {
    if (viewer.isMember !== null || checked.current) return
    checked.current = true
    // Best effort: without an answer the section just stays hidden.
    refresh({ guildId }).catch(() => {})
  }, [guildId, viewer.isMember, refresh])

  const stats = useQuery(
    api.leaderboards.userStats,
    viewer.isMember ? { guildId, userId: viewer.discordId } : "skip",
  )
  if (!viewer.isMember) return null
  if (!stats) return <Skeleton className="h-48" />

  return (
    <Card>
      <CardHeader>
        <CardTitle className="flex items-center gap-2">
          <UserAvatar name={stats.displayName ?? "You"} avatarUrl={stats.avatarUrl} className="size-6" />
          Your stats
        </CardTitle>
        <CardDescription>
          {stats.displayName ? `${stats.displayName} (you)` : "You"}, for the current day, week, month and year
        </CardDescription>
      </CardHeader>
      <CardContent>
        {stats.stats.length === 0 ? (
          <p className="py-6 text-center text-sm text-muted-foreground">No trackers yet.</p>
        ) : (
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Tracker</TableHead>
                {PERIODS.map((p) => (
                  <TableHead key={p.value} className="text-end">
                    {p.label}
                  </TableHead>
                ))}
              </TableRow>
            </TableHeader>
            <TableBody>
              {stats.stats.map(({ tracker, counts }) => (
                <TableRow key={tracker.key}>
                  <TableCell>
                    <div className="flex items-center gap-2">
                      <EmojiGlyph display={tracker.emojiDisplay} imageUrl={tracker.emojiImageUrl} className="size-4 text-base" />
                      <span className="truncate">{tracker.name}</span>
                    </div>
                  </TableCell>
                  {PERIODS.map((p) => (
                    <TableCell
                      key={p.value}
                      className={counts[p.value] ? "text-end font-medium tabular-nums" : "text-end tabular-nums text-muted-foreground"}
                    >
                      {counts[p.value]}
                    </TableCell>
                  ))}
                </TableRow>
              ))}
            </TableBody>
          </Table>
        )}
      </CardContent>
    </Card>
  )
}

/** Public board, nobody signed in: a quiet nudge to see your own counts. */
function SignInForStats() {
  const { signIn } = useSignInWithDiscord(api.auth)
  const [pending, setPending] = React.useState(false)
  return (
    <p className="text-sm text-muted-foreground">
      In this server?{" "}
      <Button
        variant="link"
        className="h-auto p-0 align-baseline"
        disabled={pending}
        onClick={async () => {
          setPending(true)
          const result = await signIn()
          if (result.status !== "redirect") setPending(false)
        }}
      >
        Sign in with Discord
      </Button>{" "}
      to see your own stats.
    </p>
  )
}
