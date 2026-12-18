"use client"

import Image from "next/image"
import Link from "next/link"
import { useConvexAuth, useQuery } from "convex/react"
import { api } from "@repo/backend/convex/_generated/api"
import { Icon } from "@/components/ui/icon"
import {
  ArrowRight01Icon,
  BubbleChatIcon,
  DashboardSquare01Icon,
  DiscordIcon,
  Globe02Icon,
  LiveStreaming01Icon,
  RankingIcon,
  Shield01Icon,
} from "@hugeicons/core-free-icons"

import { AddOttoButton } from "@/components/app/add-otto"
import { homeFor } from "@/components/app/mode"
import { SignInMenu } from "@/components/app/sign-in-menu"
import { SiteHeader } from "@/components/app/site-header"
import { UserMenu } from "@/components/app/user-menu"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card"
import { Separator } from "@/components/ui/separator"
import { Table, TableBody, TableCell, TableRow } from "@/components/ui/table"
import { ANALYTICS_ENABLED } from "@/lib/analytics"
import { BRAND, SITE } from "@/lib/site"

const FEATURES = [
  {
    icon: RankingIcon,
    title: "Leaderboards for any emoji",
    description:
      "Pick an emoji and Otto counts every reaction it gets. Thank-yous, great memes, helpful answers: whatever your server wants to recognize.",
  },
  {
    icon: BubbleChatIcon,
    title: "Catchphrase counters",
    description:
      "Count how often your server says its inside jokes. Otto can even go back through past messages, so the leaderboard starts full.",
  },
  {
    icon: Shield01Icon,
    title: "Your rules",
    description:
      "Keep some trackers mods-only (the ban hammer is a classic), choose which roles can react, and skip reactions to your own messages.",
  },
  {
    icon: LiveStreaming01Icon,
    title: "Live alerts",
    description:
      "Follow Twitch and YouTube channels and Otto posts the moment they go live, in the channel you pick, with an optional role ping and your own message.",
  },
  {
    icon: Globe02Icon,
    title: "Public leaderboards",
    description:
      "Share a link to your server's leaderboards for today, this week, this month, this year or all time. No sign-in needed to view.",
  },
  {
    icon: DashboardSquare01Icon,
    title: "Discord or the web",
    description:
      "Every setting works through slash commands and this dashboard. Mods sign in with Discord, and every change is logged.",
  },
]

const STEPS = [
  {
    title: "Invite Otto",
    body: "Add it to a server you manage. It sets itself up with a couple of starter trackers.",
  },
  {
    title: "Make it yours",
    body: "Create trackers with your server's own emoji, follow your streamers, and choose who can manage Otto.",
  },
  {
    title: "Watch it work",
    body: "Leaderboards fill up as people react. Check them with a slash command, on the dashboard, or on a public page.",
  },
]

const COMMANDS: { command: string; description: string; mods?: boolean }[] = [
  { command: "/kudos, /bans, …", description: "Every tracker gets its own leaderboard command" },
  { command: "/stats", description: "Someone's counts across every tracker" },
  { command: "/dashboard", description: "Links to the dashboard and public leaderboards" },
  { command: "/tracker", description: "Create, edit and backfill trackers", mods: true },
  { command: "/streams", description: "Follow Twitch and YouTube channels for live alerts", mods: true },
  { command: "/summarize", description: "Catch up on a channel with an AI summary (when the server turns it on)" },
  { command: "/auto-summary", description: "Post a summary of a channel every day or week", mods: true },
  { command: "/settings", description: "Timezone, week start and who can manage Otto", mods: true },
]

const TRACKERS = ["🙌 Kudos", "😂 Memes", "💡 Big brain", "🔨 Bans"]

const SAMPLE = [
  { rank: "🥇", name: "maya", count: 42 },
  { rank: "🥈", name: "devon", count: 37 },
  { rank: "🥉", name: "sam", count: 29 },
  { rank: "4", name: "riley", count: 18 },
]

export default function Landing() {
  const { isAuthenticated } = useConvexAuth()
  const me = useQuery(api.users.me, isAuthenticated ? {} : "skip")
  // Signed in: open the dashboard in the mode they last used.
  const dashboard = homeFor(me?.mode)

  const actions = (
    <div className="flex flex-wrap gap-3">
      <AddOttoButton size="lg" icon={false}>
        <Icon icon={DiscordIcon} data-icon="inline-start" />
        Add to Discord
      </AddOttoButton>
      {isAuthenticated ? (
        <Button size="lg" variant="outline" render={<Link href={dashboard} />}>
          Open dashboard
          <Icon icon={ArrowRight01Icon} data-icon="inline-end" />
        </Button>
      ) : (
        <SignInMenu size="lg" variant="outline" label="Sign in to the dashboard" />
      )}
    </div>
  )

  return (
    <div className="flex min-h-svh flex-col">
      <title>{SITE.title}</title>
      <SiteHeader>
        {isAuthenticated ? (
          <>
            <Button variant="ghost" render={<Link href={dashboard} />}>
              Dashboard
            </Button>
            <UserMenu />
          </>
        ) : (
          <SignInMenu />
        )}
      </SiteHeader>

      <main className="flex flex-1 flex-col">
        {/* Hero */}
        <section className="mx-auto grid w-full max-w-6xl items-center gap-12 px-4 py-16 md:grid-cols-2 md:px-8 md:py-24">
          <div className="flex flex-col gap-6">
            <div className="flex items-center gap-4">
              <Image src={BRAND.logo} alt={`${SITE.name}, the mascot`} width={72} height={72} priority />
              <Badge variant="secondary">Discord bot</Badge>
            </div>
            <h1 className="text-4xl font-semibold tracking-tight text-balance md:text-5xl">
              The friendly bot that celebrates your community.
            </h1>
            <p className="max-w-prose text-lg text-pretty text-muted-foreground">
              {SITE.name} turns emoji reactions into leaderboards and lets everyone know when your streamers go live.
              Manage it with slash commands or right here on the web.
            </p>
            {actions}
            <p className="text-sm text-muted-foreground">Works the moment it joins your server. No setup required.</p>
          </div>

          <div className="flex flex-col gap-4" aria-label="Examples of what Otto posts">
            <Card>
              <CardHeader>
                <div className="flex flex-wrap gap-2">
                  {TRACKERS.map((tracker, index) => (
                    <Badge key={tracker} variant={index === 0 ? "default" : "outline"}>
                      {tracker}
                    </Badge>
                  ))}
                </div>
                <CardTitle className="pt-2">Kudos leaderboard</CardTitle>
                <CardDescription>This month</CardDescription>
              </CardHeader>
              <CardContent>
                <Table>
                  <TableBody>
                    {SAMPLE.map((row) => (
                      <TableRow key={row.name}>
                        <TableCell className="w-10">{row.rank}</TableCell>
                        <TableCell>@{row.name}</TableCell>
                        <TableCell className="text-end font-medium tabular-nums">{row.count}</TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              </CardContent>
            </Card>
            <Card size="sm">
              <CardHeader>
                <CardTitle className="flex items-center gap-2">
                  <Badge variant="destructive">Live</Badge>
                  nova_plays is live on Twitch
                </CardTitle>
                <CardDescription>Posted in #stream-alerts, pinging @Live Crew</CardDescription>
              </CardHeader>
            </Card>
          </div>
        </section>

        <Separator />

        {/* Features */}
        <section className="mx-auto flex w-full max-w-6xl flex-col gap-8 px-4 py-16 md:px-8">
          <div className="flex flex-col gap-2">
            <h2 className="text-2xl font-semibold tracking-tight">What {SITE.name} does</h2>
            <p className="text-muted-foreground">Here&apos;s what it can do today, with more on the way.</p>
          </div>
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {FEATURES.map((feature) => (
              <Card key={feature.title}>
                <CardHeader>
                  <CardTitle className="flex items-center gap-2">
                    <Icon icon={feature.icon} />
                    {feature.title}
                  </CardTitle>
                  <CardDescription>{feature.description}</CardDescription>
                </CardHeader>
              </Card>
            ))}
          </div>
        </section>

        <Separator />

        {/* How it works + commands */}
        <section className="mx-auto grid w-full max-w-6xl gap-12 px-4 py-16 md:grid-cols-2 md:px-8">
          <div className="flex flex-col gap-8">
            <h2 className="text-2xl font-semibold tracking-tight">Get started in a minute</h2>
            <ol className="flex flex-col gap-6">
              {STEPS.map((step, index) => (
                <li key={step.title} className="flex gap-4">
                  <span className="flex size-8 shrink-0 items-center justify-center border font-medium tabular-nums">
                    {index + 1}
                  </span>
                  <div className="flex flex-col gap-1">
                    <span className="font-medium">{step.title}</span>
                    <span className="text-muted-foreground">{step.body}</span>
                  </div>
                </li>
              ))}
            </ol>
          </div>
          <div className="flex flex-col gap-8">
            <div className="flex flex-col gap-2">
              <h2 className="text-2xl font-semibold tracking-tight">Commands</h2>
              <p className="text-muted-foreground">Everything here also works from the dashboard.</p>
            </div>
            <Table>
              <TableBody>
                {COMMANDS.map(({ command, description, mods }) => (
                  <TableRow key={command}>
                    <TableCell className="font-mono">{command}</TableCell>
                    <TableCell className="whitespace-normal text-muted-foreground">{description}</TableCell>
                    <TableCell className="text-end">{mods && <Badge variant="outline">Mods</Badge>}</TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </div>
        </section>

        <Separator />

        {/* Closing call to action */}
        <section className="mx-auto flex w-full max-w-6xl flex-col items-start gap-6 px-4 py-16 md:px-8">
          <div className="flex flex-col gap-2">
            <h2 className="text-2xl font-semibold tracking-tight">Bring {SITE.name} to your server</h2>
            <p className="text-muted-foreground">Add it to a server you manage and it starts counting right away.</p>
          </div>
          {actions}
        </section>
      </main>

      <footer className="flex flex-wrap justify-between gap-2 border-t px-4 py-6 text-sm text-muted-foreground md:px-8">
        <span className="flex gap-4">
          <span>{SITE.name}</span>
          <Link href="/brand" className="underline-offset-4 hover:text-foreground hover:underline">
            Brand
          </Link>
        </span>
        <span>Not affiliated with Discord, Twitch or YouTube.</span>
        {ANALYTICS_ENABLED && (
          <p className="basis-full text-pretty">
            We count page visits and a few actions (like creating a tracker) to make {SITE.name} better. No names,
            messages or server details, and we skip browsers that ask not to be tracked.
          </p>
        )}
      </footer>
    </div>
  )
}
