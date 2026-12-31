"use client"

import Link from "next/link"
import { useMutation, useQuery } from "convex/react"
import { api } from "@repo/backend/convex/_generated/api"
import { Icon } from "@/components/ui/icon"
import { TEXT_LINK } from "@/components/app/links"
import { Add01Icon, Alert02Icon, ArrowRight01Icon, TallyFiveIcon } from "@hugeicons/core-free-icons"

import { CopyLeaderboardLink } from "@/components/app/copy-leaderboard-link"
import { ROW_ACTIONS_BELOW_ON_PHONES } from "@/components/app/row-actions"
import { EmojiGlyph } from "@/components/app/emoji"
import { usesText } from "@/components/app/leaderboard-view"
import { matchText } from "@repo/backend/convex/lib/pattern"
import { MatchupsSection } from "@/components/app/matchups-section"
import { useGuild } from "@/components/app/guild-context"
import { usePostProblemText } from "@/components/app/post-problems"
import { atLimit, ListLimitFooter } from "@/components/app/list-limit"
import { JobStatus, type Tracker } from "@/components/app/trackers/backfill"
import { UnreadableChannels } from "@/components/app/trackers/fields"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Empty, EmptyContent, EmptyDescription, EmptyHeader, EmptyMedia, EmptyTitle } from "@/components/ui/empty"
import { Item, ItemActions, ItemContent, ItemDescription, ItemGroup, ItemMedia, ItemTitle } from "@/components/ui/item"
import { Skeleton } from "@/components/ui/skeleton"
import { Switch } from "@/components/ui/switch"
import { toast } from "@/components/ui/toast"
import { track } from "@/lib/analytics"
import { errorMessage } from "@/lib/errors"

export default function TrackersPage() {
  const { guildId, roleName, channelName } = useGuild()
  const trackers = useQuery(api.trackers.list, { guildId })
  const jobs = useQuery(api.backfill.latest, { guildId })
  const settings = useQuery(api.guilds.getSettings, { guildId })
  const limits = useQuery(api.guilds.listLimits, { guildId })
  const postProblem = usePostProblemText("announcements")
  const update = useMutation(api.trackers.update)
  const full = !!trackers && atLimit(trackers.length, limits?.trackers)
  const newTracker = `/g/${guildId}/trackers/new`

  const toggle = async (tracker: Tracker, enabled: boolean) => {
    try {
      await update({ guildId, trackerId: tracker._id, enabled })
      track("tracker_toggled", { on: enabled })
    } catch (error) {
      toast.add({ title: "Couldn't update", description: errorMessage(error), type: "error" })
    }
  }

  return (
    <div className="flex max-w-3xl flex-col gap-6">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div className="flex max-w-prose flex-col gap-1 text-sm text-muted-foreground">
          <p>Count reactions, phrases, emoji use or soundboard sounds in the channels Otto can see.</p>
          <p>
            See who&apos;s winning on{" "}
            <Link href={`/g/${guildId}/leaderboards`} className={TEXT_LINK}>
              Leaderboards
            </Link>
            .
          </p>
        </div>
        <Button disabled={full} {...(!full && { render: <Link href={newTracker} /> })}>
          <Icon icon={Add01Icon} data-icon="inline-start" />
          New tracker
        </Button>
      </div>

      {trackers !== undefined && trackers.length > 0 && <UnreadableChannels />}

      {trackers === undefined ? (
        <div className="flex flex-col gap-3">
          <Skeleton className="h-20" />
          <Skeleton className="h-20" />
        </div>
      ) : trackers.length === 0 ? (
        <Empty className="border">
          <EmptyHeader>
            <EmptyMedia variant="icon">
              <Icon icon={TallyFiveIcon} />
            </EmptyMedia>
            <EmptyTitle>No trackers yet</EmptyTitle>
            <EmptyDescription>Make one to count something, like 🙌 reactions for a Kudos tracker.</EmptyDescription>
          </EmptyHeader>
          <EmptyContent>
            <Button render={<Link href={newTracker} />}>New tracker</Button>
          </EmptyContent>
        </Empty>
      ) : (
        <>
          <ItemGroup>
            {trackers.map((tracker) => {
              const href = `/g/${guildId}/trackers/${encodeURIComponent(tracker.key)}`
              return (
                <Item key={tracker._id} variant="outline">
                  <ItemMedia>
                    <EmojiGlyph display={tracker.emojiDisplay} imageUrl={tracker.emojiImageUrl} className="size-5" />
                  </ItemMedia>
                  <ItemContent>
                    <ItemTitle>
                      <Link href={href} className="hover:underline hover:underline-offset-4">
                        {tracker.name}
                      </Link>
                      <Badge variant="secondary" className="font-mono">
                        /{tracker.key}
                      </Badge>
                      {!tracker.enabled && <Badge variant="outline">Off</Badge>}
                    </ItemTitle>
                    {tracker.description && <p className="text-sm">{tracker.description}</p>}
                    <ItemDescription>
                      {tracker.kind === "phrase"
                        ? `Counts messages that ${matchText(tracker)}`
                        : tracker.kind === "emojiUse"
                          ? `Counts ${usesText(tracker)}${tracker.countReactions ? ", and reactions" : ""}`
                          : tracker.kind === "soundboard"
                            ? tracker.sounds.length
                              ? `Counts plays of ${tracker.sounds.map((s) => s.name).join(", ")}`
                              : "Counts every soundboard sound played"
                            : tracker.access === "everyone"
                              ? "Anyone can react"
                              : tracker.roleIds.length
                                ? `Server admins and ${tracker.roleIds.map(roleName).join(", ")} can react`
                                : "Only server admins can react"}
                      {tracker.channelMode !== "all" && (
                        <>
                          . {tracker.channelMode === "only" ? "Only in" : "Everywhere except"}{" "}
                          {tracker.channelIds.map(channelName).join(", ")}
                        </>
                      )}
                      {tracker.announce && <>. Announces in {channelName(tracker.announce.channelId)}</>}
                    </ItemDescription>
                    {tracker.announceError && (
                      <p className="flex items-start gap-1.5 text-sm text-warning">
                        <Icon icon={Alert02Icon} className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
                        {postProblem(tracker.announce?.channelId) ?? tracker.announceError}
                      </p>
                    )}
                    <JobStatus job={jobs?.find((j) => j.trackerId === tracker._id)} />
                  </ItemContent>
                  <ItemActions className={ROW_ACTIONS_BELOW_ON_PHONES}>
                    {settings && (
                      <CopyLeaderboardLink
                        guildId={guildId}
                        guildName={settings.name}
                        visibility={settings.leaderboardVisibility}
                        canManage
                        tracker={tracker.key}
                      />
                    )}
                    <Switch
                      checked={tracker.enabled}
                      onCheckedChange={(checked) => void toggle(tracker, checked)}
                      aria-label={tracker.name}
                    />
                    <Button variant="outline" render={<Link href={href} />}>
                      Manage
                      <Icon icon={ArrowRight01Icon} data-icon="inline-end" />
                    </Button>
                  </ItemActions>
                </Item>
              )
            })}
          </ItemGroup>
          <ListLimitFooter count={trackers.length} max={limits?.trackers} things="trackers" />
          <div className="pt-6">
            <MatchupsSection trackers={trackers} />
          </div>
        </>
      )}
    </div>
  )
}
