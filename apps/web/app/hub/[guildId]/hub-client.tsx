"use client"

import * as React from "react"
import { useParams } from "next/navigation"
import { useAction, useConvexAuth, useQuery } from "convex/react"
import { api } from "@repo/backend/convex/_generated/api"
import { Icon } from "@/components/ui/icon"
import { LockIcon, UserGroupIcon } from "@hugeicons/core-free-icons"

import { AppShell } from "@/components/app/app-shell"
import { EmojiGlyph } from "@/components/app/emoji"
import { GuildAvatar, UserAvatar } from "@/components/app/guild-avatar"
import { LeaderboardView } from "@/components/app/leaderboard-view"
import { memberGroups } from "@/components/app/member-nav"
import { ServerSwitcher } from "@/components/app/server-switcher"
import { SignInCard } from "@/components/app/sign-in-card"
import { HubTopReactions } from "@/components/app/top-reactions"
import { Button } from "@/components/ui/button"
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card"
import { Empty, EmptyContent, EmptyDescription, EmptyHeader, EmptyMedia, EmptyTitle } from "@/components/ui/empty"
import { Skeleton } from "@/components/ui/skeleton"
import { Spinner } from "@/components/ui/spinner"
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table"
import { toast } from "@/components/ui/toast"
import { SIGN_IN_FAILED, useDiscordSignIn } from "@/hooks/use-discord-sign-in"
import { track } from "@/lib/analytics"
import { errorMessage } from "@/lib/errors"
import { PERIODS } from "@/lib/periods"

/**
 * A server's Server Hub: its page on the web, with the leaderboards, the
 * most-used reactions and your own stats. Who can open it follows the server's
 * setting: anyone (public), people in the server after a Discord sign-in
 * (members only), or bot managers (managers only). Member mode: neutral grays.
 */
export function HubClient() {
  const { guildId } = useParams<{ guildId: string }>()
  const { isAuthenticated } = useConvexAuth()
  const guild = useQuery(api.leaderboards.leaderboardGuild, { guildId })

  const title =
    guild === undefined
      ? "Server Hub"
      : guild === null
        ? "Server Hub not available"
        : guild.name
          ? `${guild.name} Server Hub`
          : "Private Server Hub"
  const named = guild?.name ? { name: guild.name, iconUrl: guild.iconUrl } : null

  return (
    <AppShell
      mode="member"
      guildId={guildId}
      place={named ? `${named.name} Server Hub` : undefined}
      switcher={<ServerSwitcher mode="member" guildId={guildId} current={named} />}
      groups={memberGroups({
        signedIn: isAuthenticated,
        server: named ? { guildId, name: named.name } : undefined,
      })}
      active={`/hub/${guildId}`}
      title="Server Hub"
    >
      <title>{title}</title>
      <div className="mx-auto flex w-full max-w-3xl flex-col gap-6">
        {guild === undefined ? (
          <>
            <Skeleton className="h-12 w-64" />
            <Skeleton className="h-96" />
          </>
        ) : guild === null ? (
          <Empty className="border">
            <EmptyHeader>
              <EmptyTitle>Server Hub not available</EmptyTitle>
              <EmptyDescription>Otto isn&apos;t in this server, or the link is wrong.</EmptyDescription>
            </EmptyHeader>
          </Empty>
        ) : guild.access === "ok" ? (
          <>
            <GuildHeading
              name={guild.name}
              iconUrl={guild.iconUrl}
              description={`Days and weeks follow the server's timezone (${guild.timezone}).`}
            />
            <LeaderboardView guildId={guildId} trackers={guild.trackers} matchups={guild.matchups} />
            {guild.viewer ? <YourStats guildId={guildId} viewer={guild.viewer} /> : <SignInForStats />}
            <HubTopReactions guildId={guildId} />
          </>
        ) : guild.access === "signin" ? (
          <div className="flex flex-col items-center gap-6 pt-8">
            {guild.name && <GuildHeading name={guild.name} iconUrl={guild.iconUrl} />}
            <SignInCard
              title={guild.name ? `Sign in to see ${guild.name}'s Server Hub` : "Sign in to see this Server Hub"}
              description={
                guild.visibility === "members"
                  ? "Only members can see it, so Otto checks that you're in the server."
                  : "Only this server's admins can see it."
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
                {guild.visibility === "members"
                  ? `Only ${guild.name} members can see this`
                  : "This Server Hub is private"}
              </EmptyTitle>
              <EmptyDescription>
                {guild.visibility === "members"
                  ? "Your Discord account isn't in this server. Just joined? Check again."
                  : "Only this server's admins can see it."}
              </EmptyDescription>
            </EmptyHeader>
            {guild.visibility === "members" && <CheckAgain guildId={guildId} />}
          </Empty>
        )}
      </div>
    </AppShell>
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
        <EmptyContent>
          <Button variant="outline" onClick={() => window.location.reload()}>
            Try again
          </Button>
        </EmptyContent>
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
          track("server_hub_access_checked")
          const { isMember } = await refresh({ guildId })
          if (!isMember) toast.add({ title: "Discord says you're still not in this server", type: "error" })
        } catch (error) {
          toast.add({ title: "Couldn't check your access", description: errorMessage(error), type: "error" })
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
function YourStats({ guildId, viewer }: { guildId: string; viewer: { discordId: string; isMember: boolean | null } }) {
  const refresh = useAction(api.access.refreshGuild)
  const checked = React.useRef(false)
  React.useEffect(() => {
    if (viewer.isMember !== null || checked.current) return
    checked.current = true
    // Best effort: without an answer the section just stays hidden.
    refresh({ guildId }).catch(() => {})
  }, [guildId, viewer.isMember, refresh])

  const stats = useQuery(api.leaderboards.userStats, viewer.isMember ? { guildId, userId: viewer.discordId } : "skip")
  if (!viewer.isMember) return null
  if (!stats) return <Skeleton className="h-48" />

  return (
    <Card>
      <CardHeader>
        <CardTitle className="flex items-center gap-2">
          <UserAvatar name={stats.displayName ?? "You"} avatarUrl={stats.avatarUrl} className="size-6" />
          Your stats
        </CardTitle>
      </CardHeader>
      <CardContent>
        {stats.stats.length === 0 ? (
          <p className="py-6 text-center text-sm text-muted-foreground">No leaderboards yet.</p>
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
                      <EmojiGlyph display={tracker.emojiDisplay} imageUrl={tracker.emojiImageUrl} className="size-4" />
                      <span className="truncate">{tracker.name}</span>
                    </div>
                  </TableCell>
                  {PERIODS.map((p) => (
                    <TableCell
                      key={p.value}
                      className={
                        counts[p.value]
                          ? "text-end font-medium tabular-nums"
                          : "text-end text-muted-foreground tabular-nums"
                      }
                    >
                      {counts[p.value]}
                    </TableCell>
                  ))}
                </TableRow>
              ))}
              {stats.matchups.length > 0 && (
                <TableRow className="hover:bg-transparent">
                  <TableHead scope="rowgroup" colSpan={PERIODS.length + 1} className="h-16 pb-2.5 align-bottom">
                    Matchup lead
                  </TableHead>
                </TableRow>
              )}
              {stats.matchups.map(({ matchup, leads }) => (
                <TableRow key={matchup.key}>
                  <TableCell>
                    <div className="flex items-center gap-2">
                      <EmojiGlyph display={matchup.emojiDisplay} imageUrl={matchup.emojiImageUrl} className="size-4" />
                      <span className="truncate">{matchup.name}</span>
                    </div>
                  </TableCell>
                  {PERIODS.map((p) => {
                    const { side, lead } = leads[p.value]
                    return (
                      <TableCell key={p.value} className="text-end tabular-nums">
                        {side ? (
                          <span className="inline-flex items-center gap-1.5 font-medium">
                            {lead}
                            <EmojiGlyph
                              display={matchup[side].emojiDisplay}
                              imageUrl={matchup[side].emojiImageUrl}
                              className="size-4"
                            />
                            <span className="sr-only">{matchup[side].name}</span>
                          </span>
                        ) : (
                          <span className="text-muted-foreground">Even</span>
                        )}
                      </TableCell>
                    )
                  })}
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
  const { start, pending } = useDiscordSignIn("hub")
  return (
    <p className="text-sm text-muted-foreground">
      In this server?{" "}
      <Button
        variant="link"
        className="h-auto p-0 align-baseline"
        disabled={pending}
        onClick={async () => {
          if (!(await start())) toast.add({ ...SIGN_IN_FAILED, type: "error" })
        }}
      >
        Sign in with Discord
      </Button>{" "}
      to see your own stats.
    </p>
  )
}
