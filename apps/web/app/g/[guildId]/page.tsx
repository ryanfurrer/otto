"use client"

import Link from "next/link"
import { useQuery } from "convex/react"
import { api } from "@repo/backend/convex/_generated/api"
import { matchText } from "@repo/backend/convex/lib/pattern"
import type { FunctionReturnType } from "convex/server"
import { Icon } from "@/components/ui/icon"
import {
  ArrowRight01Icon,
  BubbleChatIcon,
  Globe02Icon,
  LiveStreaming01Icon,
  TallyFiveIcon,
} from "@hugeicons/core-free-icons"

import { AiFeaturesPrompt } from "@/components/app/ai-features-prompt"
import { EmojiGlyph } from "@/components/app/emoji"
import { GHOST_BLEED } from "@/components/app/ghost-bleed"
import { MoreLink, TEXT_LINK } from "@/components/app/links"
import { ManageTopReactions } from "@/components/app/top-reactions"
import { UserAvatar } from "@/components/app/guild-avatar"
import { useGuild } from "@/components/app/guild-context"
import { phraseList, usesText } from "@/components/app/leaderboard-view"
import { timeAgo } from "@/lib/time"
import { PostProblems } from "@/components/app/post-problems"
import { RestoreDataNotice } from "@/components/app/server-data"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Card, CardAction, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card"
import { Item, ItemActions, ItemContent, ItemDescription, ItemGroup, ItemMedia, ItemTitle } from "@/components/ui/item"
import { Skeleton } from "@/components/ui/skeleton"
import { actionPhrase } from "@/lib/audit"
import { nameMentions } from "@/lib/mentions"

type Overview = FunctionReturnType<typeof api.guilds.overview>

const MEDALS = ["🥇", "🥈", "🥉"]

export default function OverviewPage() {
  const { guildId, channelName, roleName } = useGuild()
  const data = useQuery(api.guilds.overview, { guildId })

  if (data === undefined) {
    return (
      <div className="grid max-w-5xl gap-4 md:grid-cols-2 lg:grid-cols-3">
        <Skeleton className="h-48" />
        <Skeleton className="h-48" />
        <Skeleton className="h-48" />
      </div>
    )
  }

  const base = `/g/${guildId}`
  return (
    <div className="flex max-w-5xl flex-col gap-10">
      <RestoreDataNotice />
      <PostProblems />
      {data.askAboutAi && <AiFeaturesPrompt />}
      <Suggestions data={data} base={base} />

      <section className="flex flex-col gap-4">
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <h2 className="trim-y font-medium">
            This week <span className="text-sm font-normal text-muted-foreground">({data.weekLabel})</span>
          </h2>
          <MoreLink href={`${base}/leaderboards`}>All leaderboards</MoreLink>
        </div>
        {data.boards.length === 0 ? (
          <Card>
            <CardContent className="text-sm text-muted-foreground">
              No trackers are on.{" "}
              <Link href={`${base}/trackers`} className={TEXT_LINK}>
                Turn one on or set one up
              </Link>{" "}
              to start a leaderboard.
            </CardContent>
          </Card>
        ) : (
          <div className="grid gap-4 md:grid-cols-2 lg:grid-cols-3">
            {data.boards.map(({ tracker, top }) => (
              <Card key={tracker._id} size="sm">
                <CardHeader>
                  <CardTitle className="flex items-center gap-2">
                    <EmojiGlyph display={tracker.emojiDisplay} imageUrl={tracker.emojiImageUrl} className="size-5" />
                    <span className="truncate">{tracker.name}</span>
                  </CardTitle>
                  <CardAction>
                    {/* Pulled out like MoreLink: the chevron lines up with the counts below it,
                        and sits centered on the title's emoji. */}
                    <Button
                      variant="ghost"
                      size="icon-sm"
                      className={GHOST_BLEED.iconSmEnd}
                      aria-label={`Open the ${tracker.name} leaderboard`}
                      render={
                        <Link href={`${base}/leaderboards?tracker=${encodeURIComponent(tracker.key)}&period=week`} />
                      }
                    >
                      <Icon icon={ArrowRight01Icon} />
                    </Button>
                  </CardAction>
                </CardHeader>
                <CardContent>
                  {top.length === 0 ? (
                    <p className="text-sm text-muted-foreground">
                      {tracker.kind === "phrase"
                        ? tracker.pattern
                          ? `No messages ${matchText(tracker)} yet this week.`
                          : `Nobody has said ${phraseList(tracker.phrases)} yet this week.`
                        : tracker.kind === "emojiUse"
                          ? `Nobody has sent ${usesText(tracker)} yet this week.`
                          : tracker.kind === "soundboard"
                            ? "Nobody has played a sound yet this week."
                            : "Nobody yet this week."}
                    </p>
                  ) : (
                    <ol className="flex flex-col gap-2">
                      {top.map((entry, i) => (
                        <li key={entry.userId} className="flex items-center gap-2 text-sm">
                          <span className="flex w-5 justify-center" aria-label={`Rank ${i + 1}`}>
                            <EmojiGlyph display={MEDALS[i]} className="size-4" />
                          </span>
                          <UserAvatar name={entry.displayName} avatarUrl={entry.avatarUrl} className="size-6" />
                          <span className="min-w-0 flex-1 truncate">{entry.displayName}</span>
                          <span className="font-medium tabular-nums">{entry.count}</span>
                        </li>
                      ))}
                    </ol>
                  )}
                </CardContent>
              </Card>
            ))}
          </div>
        )}
      </section>

      <div className="grid gap-4 md:grid-cols-2">
        <Card>
          <CardHeader>
            <CardTitle>Live now</CardTitle>
            {data.alertCount > 0 && (
              <CardDescription>
                Watching {data.alertCount} {data.alertCount === 1 ? "streamer" : "streamers"}.
              </CardDescription>
            )}
            <CardAction>
              <MoreLink href={`${base}/streams`}>Live alerts</MoreLink>
            </CardAction>
          </CardHeader>
          <CardContent>
            {data.live.length === 0 ? (
              <p className="text-sm text-muted-foreground">
                {data.alertCount === 0 ? "No live alerts set up." : "Nobody is live."}
              </p>
            ) : (
              <ItemGroup>
                {data.live.map((s) => (
                  <Item key={s.login} size="sm" render={<a href={s.url} target="_blank" rel="noreferrer" />}>
                    <ItemMedia>
                      <UserAvatar name={s.displayName} avatarUrl={s.avatarUrl} className="size-8" />
                    </ItemMedia>
                    <ItemContent>
                      <ItemTitle>{s.displayName}</ItemTitle>
                      <ItemDescription>{s.platform === "youtube" ? "YouTube" : "Twitch"}</ItemDescription>
                    </ItemContent>
                    <ItemActions>
                      <Badge variant="destructive">Live</Badge>
                    </ItemActions>
                  </Item>
                ))}
              </ItemGroup>
            )}
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle>Recent changes</CardTitle>
            <CardDescription>From Discord and this dashboard.</CardDescription>
            <CardAction>
              <MoreLink href={`${base}/audit`}>Audit log</MoreLink>
            </CardAction>
          </CardHeader>
          <CardContent>
            {data.recent.length === 0 ? (
              <p className="text-sm text-muted-foreground">No changes yet.</p>
            ) : (
              <ul className="flex flex-col gap-3">
                {data.recent.map((row) => (
                  <li key={row._id} className="flex items-start gap-2 text-sm">
                    <UserAvatar name={row.actor.displayName} avatarUrl={row.actor.avatarUrl} className="size-6" />
                    <div className="flex min-w-0 flex-1 flex-col">
                      <span className="truncate">
                        {row.actor.displayName}{" "}
                        <span className="text-muted-foreground">{actionPhrase(row.action)}</span>
                      </span>
                      {row.details && (
                        <span className="truncate text-muted-foreground">
                          {nameMentions(row.details, { channelName, roleName })}
                        </span>
                      )}
                    </div>
                    <time className="shrink-0 text-xs text-muted-foreground" dateTime={new Date(row.at).toISOString()}>
                      {timeAgo(row.at)}
                    </time>
                  </li>
                ))}
              </ul>
            )}
          </CardContent>
        </Card>

        <ManageTopReactions guildId={guildId} />
      </div>
    </div>
  )
}

/** Next steps for features the server hasn't tried yet. Hidden once everything's set up. */
function Suggestions({ data, base }: { data: Overview; base: string }) {
  const hasPhrase = data.boards.some((b) => b.tracker.kind === "phrase")
  const tips = [
    data.trackerCount === 0 && {
      icon: TallyFiveIcon,
      title: "Create a tracker",
      description: "Count an emoji reaction, like 🙌 for kudos, and get a leaderboard for it.",
      href: `${base}/trackers`,
    },
    data.trackerCount > 0 &&
      !hasPhrase && {
        icon: BubbleChatIcon,
        title: "Track a catchphrase",
        description: 'Count messages that say a phrase, like "ayo wtf".',
        href: `${base}/trackers`,
      },
    data.alertCount === 0 && {
      icon: LiveStreaming01Icon,
      title: "Add a live alert",
      description: "Post in Discord when a Twitch or YouTube channel goes live.",
      href: `${base}/streams`,
    },
    data.leaderboardVisibility === "managers" && {
      icon: Globe02Icon,
      title: "Open the Server Hub to members",
      description: "Members can see leaderboards on the web, and commands like /kudos link to them.",
      href: `${base}/settings`,
    },
  ].filter((t) => t !== false)

  if (tips.length === 0) return null
  return (
    <section className="flex flex-col gap-4">
      <h2 className="trim-y font-medium">Try next</h2>
      <ItemGroup className="grid gap-3 md:grid-cols-2">
        {tips.map((tip) => (
          <Item key={tip.title} variant="outline" render={<Link href={tip.href} />}>
            <ItemMedia variant="icon">
              <Icon icon={tip.icon} />
            </ItemMedia>
            <ItemContent>
              <ItemTitle>{tip.title}</ItemTitle>
              <ItemDescription>{tip.description}</ItemDescription>
            </ItemContent>
            <ItemActions>
              <Icon icon={ArrowRight01Icon} className="chevron-bleed-e size-4 text-muted-foreground" />
            </ItemActions>
          </Item>
        ))}
      </ItemGroup>
    </section>
  )
}
