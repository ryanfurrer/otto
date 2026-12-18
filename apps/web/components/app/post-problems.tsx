"use client"

import Link from "next/link"
import { useQuery } from "convex/react"
import { api } from "@repo/backend/convex/_generated/api"
import { Alert02Icon } from "@hugeicons/core-free-icons"
import { describePostProblem, listWords, type PostFeature } from "@repo/backend/convex/lib/postProblems"

import { useGuild } from "@/components/app/guild-context"
import { trackerLabel } from "@/components/app/leaderboard-view"
import { TEXT_LINK } from "@/components/app/links"
import { MenuPath } from "@/components/app/menu-path"
import { NoticesChannelLine } from "@/components/app/notices-channel"
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert"
import { Icon } from "@/components/ui/icon"
import { timeAgo } from "@/lib/time"
import { cn } from "@/lib/utils"

/**
 * Where Otto tried to post on its own (live alerts, summaries, tracker
 * announcements) but Discord refused. On Overview it lists every
 * problem with a link to the page that fixes it; on a feature's page, pass
 * `feature` to show only that feature's, without the link back to itself.
 * Shows nothing when there's no problem.
 */
export function PostProblems({ feature, className }: { feature?: PostFeature; className?: string }) {
  const { guildId, resources, channelName } = useGuild()
  const problems = useQuery(api.postFailures.list, feature ? { guildId, feature } : { guildId })
  if (!problems || problems.length === 0) return null

  const known = new Set(resources?.allChannels.map((c) => c.id))
  const named = [...new Set(problems.map((p) => p.channelId))]
  const title =
    named.length <= 3 && named.every((id) => known.has(id))
      ? `Otto can't post in ${listWords(named.map(channelName))}`
      : `Otto can't post in ${named.length} ${named.length === 1 ? "channel" : "channels"}`

  return (
    <Alert variant="warning" className={className}>
      <Icon icon={Alert02Icon} />
      <AlertTitle>{title}</AlertTitle>
      <AlertDescription className="flex flex-col gap-3">
        <ul className="flex flex-col gap-2">
          {problems.map((p) => (
            <li key={p._id}>
              {describePostProblem(p, channelName(p.channelId))}{" "}
              <span className="whitespace-nowrap">(last tried {timeAgo(p.lastSeen)})</span>
              {!feature && (
                <>
                  {" "}
                  <Link href={`/g/${guildId}/${p.fix.path}`} className={cn(TEXT_LINK, "whitespace-nowrap")}>
                    Open {p.fix.tracker ? trackerLabel(p.fix.tracker) : p.fix.label}
                  </Link>
                </>
              )}
            </li>
          ))}
        </ul>
        <PostProblemHint />
        <NoticesChannelLine />
      </AlertDescription>
    </Alert>
  )
}

/** Where to fix a refused post, under the problem. */
export function PostProblemHint() {
  return (
    <p>
      Fix it in Discord under <MenuPath steps={["Edit Channel", "Permissions"]} />, or pick another channel.
      This goes away once a post there works.
    </p>
  )
}

/**
 * For a page that shows its own error for one channel, like a tracker's
 * announcements: the same sentence `PostProblems` shows, naming what Otto is
 * missing there. Returns a lookup by channel, undefined when that channel has
 * no permissions problem (a deleted channel keeps the page's own text).
 */
export function usePostProblemText(feature: PostFeature) {
  const { guildId, channelName } = useGuild()
  const problems = useQuery(api.postFailures.list, { guildId, feature })
  return (channelId: string | undefined) => {
    const problem = problems?.find((p) => p.channelId === channelId && p.reason !== "unknownChannel")
    return problem ? describePostProblem(problem, channelName(problem.channelId)) : undefined
  }
}
