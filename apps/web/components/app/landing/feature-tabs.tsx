"use client"

import * as React from "react"
import {
  AiMagicIcon,
  AlarmClockIcon,
  Bookmark02Icon,
  LiveStreaming01Icon,
  Message01Icon,
  TallyFiveIcon,
} from "@hugeicons/core-free-icons"

import { DiscordReplyPreview } from "@/components/app/discord-preview"
import { EmojiGlyph } from "@/components/app/emoji"
import { UserAvatar } from "@/components/app/guild-avatar"
import { MockChannel, MockEmbed, MockMessage, Mention } from "@/components/app/landing/discord-mock"
import { MenuPath } from "@/components/app/menu-path"
import { ScrollRow } from "@/components/app/scroll-row"
import { Badge } from "@/components/ui/badge"
import { Icon } from "@/components/ui/icon"
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs"

type Feature = {
  value: string
  label: string
  icon: React.ComponentProps<typeof Icon>["icon"]
  title: string
  body: string
  points: React.ReactNode[]
  commands: string[]
  preview: React.ReactNode
}

const FEATURES: Feature[] = [
  {
    value: "trackers",
    label: "Trackers",
    icon: TallyFiveIcon,
    title: "Leaderboards for what your server loves",
    body: "Pick an emoji, or a few, and Otto counts every reaction. Or count a phrase, like your server's favorite inside joke.",
    points: [
      "Use your server's own emoji. You can count soundboard sounds, too.",
      "Count past reactions and messages, so a new board doesn't start empty.",
      "See who's on top today, this week, this month, this year or of all time.",
      "Choose which channels count and which roles can take part.",
    ],
    commands: ["/kudos", "/stats", "/tracker"],
    preview: (
      <MockChannel name="general">
        <MockMessage author="Otto" time="Today at 9:41 AM" replyTo={{ author: "sam", text: "/ayo period: This month" }}>
          <MockEmbed eyebrow="This month" title="😮 Ayo">
            <p className="text-xs">Counts messages that say &ldquo;ayo&rdquo;</p>
            <ol className="flex flex-col gap-2">
              {[
                { medal: "🥇", name: "riley", count: 64 },
                { medal: "🥈", name: "sam", count: 52 },
                { medal: "🥉", name: "jules", count: 17 },
              ].map((row) => (
                <li key={row.name} className="flex items-center gap-2 text-foreground">
                  <span aria-hidden className="w-5">
                    {row.medal}
                  </span>
                  <UserAvatar name={row.name} className="size-5 text-[10px]" />
                  <span className="flex-1">{row.name}</span>
                  <span className="font-medium tabular-nums">{row.count}</span>
                </li>
              ))}
            </ol>
          </MockEmbed>
        </MockMessage>
      </MockChannel>
    ),
  },
  {
    value: "alerts",
    label: "Live alerts",
    icon: LiveStreaming01Icon,
    title: "Know when your streamers go live",
    body: "Follow your streamers on Twitch and YouTube. When they go live, Otto posts in the channel you pick.",
    points: [
      "Ping one role, a few, or nobody.",
      "Write your own message with the streamer, title, game and link.",
      "Twitch alerts arrive within seconds. YouTube alerts usually take a minute or two.",
    ],
    commands: ["/streams"],
    preview: (
      <MockChannel name="stream-alerts">
        <MockMessage author="Otto" time="Today at 7:02 PM">
          <p>
            <strong>nova_plays</strong> is live on Twitch! <Mention>@Live Crew</Mention>
          </p>
          <MockEmbed eyebrow="nova_plays" title="Cozy castle build, come hang out" accent="#9146ff">
            <div className="flex flex-col gap-0.5">
              <span className="text-xs font-semibold text-foreground">Playing</span>
              <span>Minecraft</span>
            </div>
            <div className="mt-1 flex aspect-video items-start bg-muted p-2">
              <Badge variant="destructive">Live</Badge>
            </div>
            <span className="text-xs">Twitch</span>
          </MockEmbed>
        </MockMessage>
      </MockChannel>
    ),
  },
  {
    value: "summaries",
    label: "Summaries",
    icon: AiMagicIcon,
    title: "Catch up on a busy channel",
    body: "Ask Otto what you missed, or have it post a summary every day or week.",
    points: [
      <>
        To start from a certain message, right-click it and pick <MenuPath steps={["Apps", "Summarize from here"]} />.
      </>,
      "Each topic links back to the messages it came from.",
      "Off until you turn it on. Messages go to Anthropic to be summarized, and Otto doesn't store them.",
    ],
    commands: ["/summarize", "/auto-summary"],
    preview: (
      <MockChannel name="general">
        <MockMessage author="Otto" time="Today at 6:00 PM">
          <MockEmbed title="Summary" accent="#8e7ab5">
            <p className="text-foreground">
              A busy afternoon: plans for Saturday&apos;s game night and a fix for stream pings.
            </p>
            <p className="text-xs">84 messages in #general, from 3 hours ago to 5 minutes ago</p>
            <div className="flex flex-col gap-0.5">
              <span className="text-xs font-semibold text-foreground">Game night</span>
              <span>
                Saturday at 8 PM. Jules is hosting and the vote is between two party games. Jump:{" "}
                <span className="text-[#006ce7] dark:text-[#00a8fc]">1</span>,{" "}
                <span className="text-[#006ce7] dark:text-[#00a8fc]">2</span>
              </span>
            </div>
            <div className="flex flex-col gap-0.5">
              <span className="text-xs font-semibold text-foreground">Stream pings</span>
              <span>
                Maya fixed the alert role, so pings work again. Jump:{" "}
                <span className="text-[#006ce7] dark:text-[#00a8fc]">1</span>
              </span>
            </div>
            <span className="text-xs">AI summary by Claude. It can get things wrong.</span>
          </MockEmbed>
        </MockMessage>
      </MockChannel>
    ),
  },
  {
    value: "answers",
    label: "Saved replies",
    icon: Message01Icon,
    title: "Answer the same question once",
    body: "Save an answer to a question people keep asking. The next time someone asks @Otto, it replies for you.",
    points: [
      "You choose the phrases that trigger each reply. No AI involved.",
      "Turn on AI answers, and Otto takes the questions your saved replies don't cover.",
      "AI answers have daily limits for each person and server. Each question goes to Anthropic with the channel's recent messages.",
    ],
    commands: ["@Otto"],
    preview: (
      <DiscordReplyPreview
        time="12:38 PM"
        asker="riley"
        question="where do I post clips?"
        reply="Clips go in #clips! Add a short title so people know what's in it."
        channelNames={["clips"]}
        className="border"
      />
    ),
  },
  {
    value: "reminders",
    label: "Reminders",
    icon: AlarmClockIcon,
    title: "Reminders, right in Discord",
    body: "Set a reminder in plain words. Otto sends it by DM or in the channel.",
    points: [
      "Use /remind me, or say @Otto remind me in 2 hours to stretch.",
      <>
        To come back to a message, right-click it and pick <MenuPath steps={["Apps", "Remind me about this"]} />.
      </>,
      "Choose where yours go off and who sees Otto's reply.",
    ],
    commands: ["/remind"],
    preview: (
      <MockChannel name="general">
        <MockMessage author="jules" time="Today at 3:58 PM">
          <p>
            <Mention>@Otto</Mention> remind me in 2 hours to stretch
          </p>
        </MockMessage>
        <MockMessage
          author="Otto"
          time="Today at 3:58 PM"
          replyTo={{ author: "jules", text: "@Otto remind me in 2 hours to stretch" }}
        >
          <p>⏰ Okay! I&apos;ll DM you today at 5:58 PM (in 2 hours): stretch</p>
        </MockMessage>
      </MockChannel>
    ),
  },
  {
    value: "saved",
    label: "Saved messages",
    icon: Bookmark02Icon,
    title: "Save a message for later",
    body: "React 🔖 to a message, and it's waiting on your saved board on the web, along with saves from your other servers.",
    points: [
      "Search it, filter by server, and remove what you're done with.",
      "Only you can see your saved board.",
      "Servers can turn saving off.",
    ],
    commands: ["🔖"],
    preview: (
      <div className="flex flex-col gap-4">
        <MockChannel name="resources">
          <MockMessage author="devon" time="Today at 1:20 PM">
            <p>Here&apos;s the guide I mentioned for setting up stream overlays, it&apos;s really good.</p>
            <div className="flex">
              <span className="flex h-7 items-center gap-1.5 rounded-md border border-[#5865f2] bg-[#5865f2]/15 px-2 text-xs font-medium text-[#4752c4] tabular-nums dark:text-[#c9cdfb]">
                <EmojiGlyph display="🔖" className="size-4" />1
              </span>
            </div>
          </MockMessage>
        </MockChannel>
        <div className="flex flex-col gap-3 border p-4 text-sm">
          <span className="font-medium">Your saved board</span>
          <div className="flex gap-3">
            <UserAvatar name="devon" className="size-8 shrink-0" />
            <div className="flex min-w-0 flex-col gap-0.5">
              <span className="truncate">
                Here&apos;s the guide I mentioned for setting up stream overlays, it&apos;s really good.
              </span>
              <span className="text-xs text-muted-foreground">devon in #resources</span>
            </div>
          </div>
        </div>
      </div>
    ),
  },
]

/**
 * What Otto does, one tab per feature: a short pitch on one side and an
 * example of it in Discord on the other. On phones the tabs scroll sideways.
 * The panel area keeps the height of the tallest panel, so switching tabs
 * doesn't move the rest of the page.
 */
export function FeatureTabs() {
  const [tab, setTab] = React.useState(FEATURES[0].value)

  return (
    <Tabs value={tab} onValueChange={(value) => setTab(value as string)} className="gap-8">
      <ScrollRow activeKey={tab}>
        <TabsList>
          {FEATURES.map((feature) => (
            <TabsTrigger key={feature.value} value={feature.value} className="px-3">
              <Icon icon={feature.icon} />
              {feature.label}
            </TabsTrigger>
          ))}
        </TabsList>
      </ScrollRow>
      {/* Every panel stays mounted in the same grid cell, so the tallest one sets the height and the page
          below doesn't jump when the tab changes. Inactive panels are inert (Base UI), so they're hidden from
          screen readers and can't take focus, and invisible here. */}
      <div className="grid grid-cols-1">
        {FEATURES.map((feature) => (
          <TabsContent
            key={feature.value}
            value={feature.value}
            keepMounted
            hidden={false}
            className="col-start-1 row-start-1 grid min-w-0 grid-cols-1 items-start gap-8 text-base inert:invisible not-inert:motion-safe:animate-in not-inert:motion-safe:duration-300 not-inert:motion-safe:fade-in md:grid-cols-2 md:gap-12"
          >
            <div className="flex flex-col gap-6">
              <div className="flex flex-col gap-3">
                <h3 className="text-xl font-semibold tracking-tight text-balance">{feature.title}</h3>
                <p className="max-w-prose text-pretty text-muted-foreground">{feature.body}</p>
              </div>
              <ul className="flex flex-col gap-3 text-sm">
                {feature.points.map((point, index) => (
                  <li key={index} className="flex gap-3">
                    <span aria-hidden className="mt-2 size-1.5 shrink-0 bg-foreground/40" />
                    <span className="text-pretty">{point}</span>
                  </li>
                ))}
              </ul>
              <div className="flex flex-wrap gap-2">
                {feature.commands.map((command) => (
                  <Badge key={command} variant="outline" className="font-mono">
                    {command}
                  </Badge>
                ))}
              </div>
            </div>
            {feature.preview}
          </TabsContent>
        ))}
      </div>
    </Tabs>
  )
}
