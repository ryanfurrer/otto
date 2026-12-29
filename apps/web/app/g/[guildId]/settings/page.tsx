"use client"

import * as React from "react"
import Link from "next/link"
import { useMutation, useQuery } from "convex/react"
import { api } from "@repo/backend/convex/_generated/api"
import { KEPT_DAYS } from "@repo/backend/convex/lib/keptAnswers"
import { VOTER_DAYS } from "@repo/backend/convex/lib/ratings"
import { Icon } from "@/components/ui/icon"
import { TEXT_LINK } from "@/components/app/links"
import { MenuPath } from "@/components/app/menu-path"
import { LinkSquare02Icon } from "@hugeicons/core-free-icons"

import { CopyLeaderboardLink, type LeaderboardVisibility } from "@/components/app/copy-leaderboard-link"
import { useGuild } from "@/components/app/guild-context"
import { NoticesChannelCard } from "@/components/app/notices-channel"
import { PageSection } from "@/components/app/page-section"
import { SECTION_SCROLL_MARGIN, SectionNavLayout, type Section } from "@/components/app/section-nav"
import { DangerZone, RestoreDataNotice } from "@/components/app/server-data"
import { Button } from "@/components/ui/button"
import { Card, CardAction, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card"
import {
  Combobox,
  ComboboxContent,
  ComboboxEmpty,
  ComboboxInput,
  ComboboxItem,
  ComboboxList,
} from "@/components/ui/combobox"
import { Field, FieldContent, FieldDescription, FieldGroup, FieldLabel } from "@/components/ui/field"
import { Skeleton } from "@/components/ui/skeleton"
import { Switch } from "@/components/ui/switch"
import { ChoiceCards } from "@/components/ui/choice-cards"
import { toast } from "@/components/ui/toast"
import { SegmentedControl } from "@/components/ui/segmented-control"
import { trackSettings } from "@/lib/analytics"
import { errorMessage } from "@/lib/errors"
import { useScrollToHash } from "@/lib/use-scroll-to-hash"

const TIMEZONES = Intl.supportedValuesOf("timeZone")

const VISIBILITY_OPTIONS: { value: LeaderboardVisibility; label: string; description: string }[] = [
  { value: "public", label: "Public", description: "Anyone with the link, no sign-in needed." },
  {
    value: "members",
    label: "Members only",
    description: "People in this server, after signing in with Discord.",
  },
  {
    value: "managers",
    label: "Managers only",
    description: "Bot managers on this dashboard. No link in /kudos and friends.",
  },
]

/** Settings' cards, in order. The AI cards share one entry, like the heading over them. */
const SECTIONS: Section[] = [
  { id: "leaderboard-periods", label: "Leaderboard periods" },
  { id: "server-hub", label: "Server Hub" },
  { id: "personal-actions", label: "Personal actions" },
  { id: "notices", label: "Notices channel" },
  { id: "ai", label: "AI" },
  { id: "danger", label: "Danger zone" },
]

const VISIBILITY_SAVED: Record<LeaderboardVisibility, string> = {
  public: "Server Hub is public",
  members: "Server Hub is members only",
  managers: "Server Hub is managers only",
}

/**
 * "Each summary reads up to 500 messages, each person can make one every 30
 * seconds, and the server can make 50 a day." with the limits in force. The
 * owner has none, so they only see the first part.
 */
function summaryLimits({
  summaryCooldownSeconds: cooldown,
  summariesPerDay: perDay,
}: {
  summaryCooldownSeconds: number | null
  summariesPerDay: number | null
}) {
  const parts = ["each summary reads up to 500 messages"]
  if (cooldown) parts.push(`each person can make one every ${cooldown} ${cooldown === 1 ? "second" : "seconds"}`)
  if (perDay != null) parts.push(`the server can make ${perDay} a day`)
  const text = parts.length > 1 ? `${parts.slice(0, -1).join(", ")}, and ${parts.at(-1)}` : parts[0]
  return `${text.charAt(0).toUpperCase()}${text.slice(1)}.`
}

export default function SettingsPage() {
  const { guildId } = useGuild()
  const settings = useQuery(api.guilds.getSettings, { guildId })
  const limits = useQuery(api.guilds.listLimits, { guildId })
  const update = useMutation(api.guilds.updateSettings)
  useScrollToHash(!!settings && !!limits)

  const save = async (changes: Omit<Parameters<typeof update>[0], "guildId">, message: string) => {
    try {
      await update({ guildId, ...changes })
      trackSettings("server", changes)
      toast.add({ title: message, type: "success" })
    } catch (error) {
      toast.add({ title: "Couldn't save", description: errorMessage(error), type: "error" })
    }
  }

  if (!settings || !limits) return <Skeleton className="h-80 max-w-4xl" />

  return (
    <SectionNavLayout sections={SECTIONS} className="max-w-4xl">
      <RestoreDataNotice />
      <Card variant="plain" id="leaderboard-periods" className={SECTION_SCROLL_MARGIN}>
        <CardHeader>
          <CardTitle>Leaderboard periods</CardTitle>
          <CardDescription>
            Daily, weekly, monthly and yearly leaderboards follow these. Changing them recounts existing reactions in
            the background.
          </CardDescription>
        </CardHeader>
        <CardContent>
          <FieldGroup>
            <Field>
              <FieldLabel htmlFor="timezone">Timezone</FieldLabel>
              <Combobox
                items={TIMEZONES}
                value={settings.timezone}
                onValueChange={(tz) => {
                  if (tz && tz !== settings.timezone) {
                    void save({ timezone: tz as string }, `Timezone set to ${tz}`)
                  }
                }}
              >
                <ComboboxInput id="timezone" placeholder="Search timezones" />
                <ComboboxContent>
                  <ComboboxEmpty>No timezone found.</ComboboxEmpty>
                  <ComboboxList>
                    {(tz: string) => (
                      <ComboboxItem key={tz} value={tz}>
                        {tz}
                      </ComboboxItem>
                    )}
                  </ComboboxList>
                </ComboboxContent>
              </Combobox>
            </Field>
            <Field>
              <FieldLabel>Weeks start on</FieldLabel>
              <SegmentedControl
                aria-label="Weeks start on"
                value={settings.weekStart}
                onValueChange={(day) => {
                  if (day !== settings.weekStart) {
                    void save({ weekStart: day }, `Weeks now start on ${day === "monday" ? "Monday" : "Sunday"}`)
                  }
                }}
                options={[
                  { value: "monday", label: "Monday" },
                  { value: "sunday", label: "Sunday" },
                ]}
              />
            </Field>
          </FieldGroup>
        </CardContent>
      </Card>

      <Card variant="plain" id="server-hub" className={SECTION_SCROLL_MARGIN}>
        <CardHeader>
          <CardTitle>Who can see the Server Hub</CardTitle>
          <CardDescription>
            The Server Hub is this server&apos;s page on the web, with its leaderboards and most-used reactions. This
            also covers the links Otto adds to /kudos and friends. Slash commands in Discord always work.
          </CardDescription>
        </CardHeader>
        <CardContent>
          <FieldGroup>
            <ChoiceCards
              aria-label="Who can see the Server Hub"
              value={settings.leaderboardVisibility}
              onValueChange={(visibility) => {
                if (visibility !== settings.leaderboardVisibility) {
                  void save({ leaderboardVisibility: visibility }, VISIBILITY_SAVED[visibility])
                }
              }}
              options={VISIBILITY_OPTIONS}
            />
            {settings.leaderboardVisibility !== "managers" && (
              <div className="flex flex-wrap gap-2">
                <Button variant="outline" render={<Link href={`/hub/${guildId}`} target="_blank" />}>
                  Open Server Hub
                  <Icon icon={LinkSquare02Icon} data-icon="inline-end" />
                </Button>
                <CopyLeaderboardLink
                  guildId={guildId}
                  guildName={settings.name}
                  visibility={settings.leaderboardVisibility}
                  canManage
                  label="Copy link"
                />
              </div>
            )}
          </FieldGroup>
        </CardContent>
      </Card>

      <Card variant="plain" id="personal-actions" className={SECTION_SCROLL_MARGIN}>
        <CardHeader>
          <CardTitle>Personal actions</CardTitle>
          <CardDescription>Let members react 🔖 to a message to save it to their own saved board.</CardDescription>
          <CardAction>
            <Switch
              aria-label="Personal actions"
              checked={settings.personalActions}
              onCheckedChange={(on) =>
                void save({ personalActions: on }, on ? "Personal actions are on" : "Personal actions are off")
              }
            />
          </CardAction>
        </CardHeader>
        <CardContent className="flex flex-col gap-3 text-sm text-muted-foreground">
          <p>
            Otto copies the message&apos;s text, author and a link to it onto the member&apos;s saved board on this
            dashboard. Only that member sees it, and Otto doesn&apos;t react or post anything. Taking the 🔖 off
            un-saves it.
          </p>
          <p>Turning this off stops new saves. Messages members already saved stay on their boards.</p>
        </CardContent>
      </Card>

      <NoticesChannelCard />

      <PageSection id="ai" title="AI">
        <Card variant="plain" id="ai-answers" className={SECTION_SCROLL_MARGIN}>
          <CardHeader>
            <CardTitle>AI answers</CardTitle>
            <CardDescription className="text-pretty">
              Members can ask @Otto anything. Otto checks your saved replies first, and answers with AI when none of
              them match.
            </CardDescription>
            <CardAction>
              <Switch
                aria-label="AI answers"
                checked={settings.aiAnswers}
                onCheckedChange={(on) => void save({ aiAnswers: on }, on ? "AI answers are on" : "AI answers are off")}
              />
            </CardAction>
          </CardHeader>
          <CardContent className="flex flex-col gap-6">
            <div className="flex flex-col gap-3 text-sm text-pretty text-muted-foreground">
              <p className="trim-t">
                To answer, Otto reads the last 10 messages in the channel, which are sent to Anthropic, Otto&apos;s AI
                provider. Up to {settings.aiPerDay.toLocaleString()} answers a day for the whole server. While this is off, Otto shows what
                it can do instead.
              </p>
              <p className="trim-b">
                Set up answers that never use AI on the{" "}
                <Link href={`/g/${guildId}/replies`} className={TEXT_LINK}>
                  Saved replies
                </Link>{" "}
                page.
              </p>
            </div>
            <Field orientation="horizontal" data-disabled={!settings.aiAnswers}>
              <FieldContent>
                <FieldLabel htmlFor="ai-answers-replies">Use your saved replies</FieldLabel>
                <FieldDescription>
                  AI answers can use your saved replies as facts about this server. They&apos;re sent to Anthropic with
                  the question.
                </FieldDescription>
              </FieldContent>
              <Switch
                id="ai-answers-replies"
                checked={settings.aiAnswersUseReplies}
                disabled={!settings.aiAnswers}
                onCheckedChange={(on) =>
                  void save(
                    { aiAnswersUseReplies: on },
                    on ? "AI answers use your saved replies" : "AI answers don't use your saved replies"
                  )
                }
              />
            </Field>
          </CardContent>
        </Card>

        <Card variant="plain">
          <CardHeader>
            <CardTitle>AI summaries</CardTitle>
            <CardDescription>
              Let members catch up on a channel with a short AI summary of what they missed.
            </CardDescription>
            <CardAction>
              <Switch
                aria-label="AI summaries"
                checked={settings.summaries}
                onCheckedChange={(on) =>
                  void save({ summaries: on }, on ? "AI summaries are on" : "AI summaries are off")
                }
              />
            </CardAction>
          </CardHeader>
          <CardContent className="flex flex-col gap-3 text-sm text-muted-foreground">
            <p>
              Members can run <code className="text-foreground">/summarize</code>, pick{" "}
              <MenuPath steps={["Apps", "Summarize from here"]} /> on a message, or mention{" "}
              <span className="text-foreground">@Otto summarize</span>. Summaries are posted in the channel;{" "}
              <code className="text-foreground">/summarize private:True</code> keeps one to yourself.
            </p>
            <p>
              To post a summary of a channel every day or week, set one up on the{" "}
              <Link href={`/g/${guildId}/summaries`} className={TEXT_LINK}>
                Summaries
              </Link>{" "}
              page or with <code className="text-foreground">/auto-summary</code>.
            </p>
            <p>
              The messages being summarized are sent to Anthropic&apos;s Claude to write the summary. Otto doesn&apos;t
              store the messages or the summaries. {summaryLimits(limits)}
            </p>
            <p>
              To limit who can use <code className="text-foreground">/summarize</code>, use Discord&apos;s{" "}
              <MenuPath steps={["Server Settings", "Integrations", "Otto"]} />.
            </p>
          </CardContent>
        </Card>

        <Card variant="plain" id="rating-buttons" className={SECTION_SCROLL_MARGIN}>
          <CardHeader>
            <CardTitle>Rating buttons</CardTitle>
            <CardDescription className="text-pretty">
              Otto adds 👍 Useful and 👎 Not useful buttons under its AI summaries and answers, so members can say
              whether they helped.
            </CardDescription>
            <CardAction>
              <Switch
                aria-label="Rating buttons"
                checked={settings.ratingReactions}
                onCheckedChange={(on) =>
                  void save({ ratingReactions: on }, on ? "Rating buttons are on" : "Rating buttons are off")
                }
              />
            </CardAction>
          </CardHeader>
          <CardContent className="flex flex-col gap-3 text-sm text-muted-foreground">
            <p className="text-pretty">
              Votes help Otto&apos;s developer make the AI replies better. They only see how many people voted each way,
              never who. Otto forgets who voted after {VOTER_DAYS} days and keeps only the counts.
            </p>
            <p className="text-pretty">
              <span className="text-foreground">When someone marks an AI answer Not useful, Otto keeps the question and
              its answer for {KEPT_DAYS} days to help make Otto better.</span> Names and mentions are taken out of the
              question, and nothing else from the channel is kept. Otto&apos;s staff review it, with help from
              Anthropic&apos;s Claude, and it&apos;s deleted once they have. Summaries and drafts aren&apos;t
              kept. Turn this switch off and nothing is kept. See the{" "}
              <Link href="/privacy#ai" className={TEXT_LINK}>
                Privacy Policy
              </Link>{" "}
              for the details.
            </p>
            <p>
              Each member gets one vote per reply and can change it or take it back.
            </p>
            <p>
              Turning this off removes the buttons from replies still open for voting, and Otto&apos;s own 👍 and 👎 from
              older replies that used reactions.
            </p>
          </CardContent>
        </Card>

        <Card variant="plain">
          <CardHeader>
            <CardTitle>Feedback write-ups</CardTitle>
            <CardDescription className="text-pretty">
              Have AI turn feedback from this server into a clear write-up for the people who make Otto. If it
              matches an open request, it&apos;s added to that one instead of filed twice.
            </CardDescription>
            <CardAction>
              <Switch
                aria-label="Feedback write-ups"
                checked={settings.feedbackWriteUps}
                onCheckedChange={(on) =>
                  void save({ feedbackWriteUps: on }, on ? "Feedback write-ups are on" : "Feedback write-ups are off")
                }
              />
            </CardAction>
          </CardHeader>
          <CardContent className="flex flex-col gap-3 text-sm text-muted-foreground">
            <p>
              When someone sends feedback with <code className="text-foreground">/feedback</code> or{" "}
              <MenuPath steps={["Apps", "Send as feedback to Otto"]} />, it&apos;s sent to
              Anthropic&apos;s Claude to write a short summary. With a message sent as feedback, the 4 messages people
              wrote before it go too, so Claude can tell what it&apos;s about. Messages by bots are left out.
            </p>
            <p>
              Their own words always go along with the write-up. Otto doesn&apos;t keep any of it once it&apos;s filed.
              Otto&apos;s staff also cap how many write-ups run each day.
            </p>
          </CardContent>
        </Card>
      </PageSection>

      <DangerZone id="danger" className={SECTION_SCROLL_MARGIN} guildName={settings.name} />
    </SectionNavLayout>
  )
}
