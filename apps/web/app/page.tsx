"use client"

import Link from "next/link"
import { useConvexAuth } from "convex/react"
import { useSignInWithDiscord } from "@convex-dev/auth/methods/discord/react"
import { api } from "@repo/backend/convex/_generated/api"
import { HugeiconsIcon } from "@hugeicons/react"
import {
  ArrowRight01Icon,
  Award01Icon,
  DiscordIcon,
  LiveStreaming01Icon,
  LegalHammerIcon,
  Settings01Icon,
} from "@hugeicons/core-free-icons"

import { UserMenu } from "@/components/app/user-menu"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card"
import { Separator } from "@/components/ui/separator"
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table"
import { inviteUrl, SITE } from "@/lib/site"

const FEATURES = [
  {
    icon: Award01Icon,
    title: "Kudos leaderboards",
    description:
      "Someone helped you out? React with the kudos emoji. Points roll up into daily, weekly, monthly, yearly and all-time leaderboards.",
  },
  {
    icon: LegalHammerIcon,
    title: "Joke bans",
    description:
      "A second tracker only your mods (or roles you pick) can use. Nobody actually gets banned, but everyone sees the count.",
  },
  {
    icon: LiveStreaming01Icon,
    title: "Twitch live alerts",
    description:
      "Paste a Twitch channel URL and the bot posts in your channel of choice the moment they go live, with an optional role ping.",
  },
  {
    icon: Settings01Icon,
    title: "Set up from anywhere",
    description:
      "Everything works out of the box. Tweak emoji, roles, timezones and alerts with slash commands or this dashboard.",
  },
]

const STEPS = [
  { title: "Add the bot", body: "Invite it to a server you manage. Kudos and bans are ready immediately." },
  { title: "React", body: "Members react with 🙌 to thank someone. Mods react with 🔨 to \"ban\" them." },
  { title: "Check the board", body: "Run /kudos or /bans in Discord, or share the public leaderboard page." },
]

const COMMANDS = [
  ["/kudos, /bans, ...", "Each tracker's leaderboard, for any period"],
  ["/stats", "One member's counts across every tracker"],
  ["/streams add", "Get alerts when a Twitch channel goes live"],
  ["/tracker", "Create and edit trackers (managers)"],
  ["/settings", "Timezone, week start, manager roles (managers)"],
  ["/dashboard", "Links to the dashboard and public leaderboard"],
]

const SAMPLE = [
  { rank: "🥇", name: "maya", count: 42 },
  { rank: "🥈", name: "devon", count: 37 },
  { rank: "🥉", name: "sam", count: 29 },
  { rank: "4", name: "riley", count: 18 },
]

export default function Landing() {
  const { isAuthenticated } = useConvexAuth()
  const { signIn } = useSignInWithDiscord(api.auth)
  const invite = inviteUrl()

  const dashboardButton = isAuthenticated ? (
    <Button size="lg" variant="outline" render={<Link href="/servers" />}>
      Open dashboard
      <HugeiconsIcon icon={ArrowRight01Icon} data-icon="inline-end" />
    </Button>
  ) : (
    <Button size="lg" variant="outline" onClick={() => void signIn({ redirectTo: `${window.location.origin}/servers` })}>
      Sign in to the dashboard
    </Button>
  )

  return (
    <div className="flex min-h-svh flex-col">
      <title>{`${SITE.name}, the Discord bot for kudos, leaderboards and live alerts`}</title>
      <header className="flex h-14 items-center justify-between border-b px-4 md:px-8">
        <Link href="/" className="font-medium">
          {SITE.name}
        </Link>
        <nav className="flex items-center gap-2">
          {isAuthenticated ? (
            <>
              <Button variant="ghost" render={<Link href="/servers" />}>
                Dashboard
              </Button>
              <UserMenu />
            </>
          ) : (
            <Button variant="ghost" onClick={() => void signIn({ redirectTo: `${window.location.origin}/servers` })}>
              Sign in
            </Button>
          )}
        </nav>
      </header>

      <main className="flex flex-1 flex-col">
        <section className="mx-auto grid w-full max-w-6xl items-center gap-12 px-4 py-16 md:grid-cols-2 md:px-8 md:py-24">
          <div className="flex flex-col gap-6">
            <Badge variant="secondary" className="self-start">
              Discord bot
            </Badge>
            <h1 className="text-4xl font-semibold tracking-tight text-balance md:text-5xl">
              Say thanks with an emoji. Keep score forever.
            </h1>
            <p className="max-w-prose text-lg text-pretty text-muted-foreground">{SITE.tagline}</p>
            <div className="flex flex-wrap gap-3">
              {invite ? (
                <Button size="lg" render={<a href={invite} target="_blank" rel="noreferrer" />}>
                  <HugeiconsIcon icon={DiscordIcon} data-icon="inline-start" />
                  Add to Discord
                </Button>
              ) : (
                <Button size="lg" disabled title="Set NEXT_PUBLIC_DISCORD_CLIENT_ID to enable">
                  <HugeiconsIcon icon={DiscordIcon} data-icon="inline-start" />
                  Add to Discord
                </Button>
              )}
              {dashboardButton}
            </div>
          </div>

          <Card aria-label="Example leaderboard">
            <CardHeader>
              <CardTitle className="flex items-center gap-2">
                <span className="text-xl">🙌</span> Kudos
              </CardTitle>
              <CardDescription>This month</CardDescription>
            </CardHeader>
            <CardContent>
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead className="w-12">#</TableHead>
                    <TableHead>Member</TableHead>
                    <TableHead className="text-end">Kudos</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {SAMPLE.map((row) => (
                    <TableRow key={row.name}>
                      <TableCell>{row.rank}</TableCell>
                      <TableCell>@{row.name}</TableCell>
                      <TableCell className="text-end font-medium tabular-nums">{row.count}</TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </CardContent>
          </Card>
        </section>

        <Separator />

        <section className="mx-auto flex w-full max-w-6xl flex-col gap-8 px-4 py-16 md:px-8">
          <h2 className="text-2xl font-semibold tracking-tight">What it does</h2>
          <div className="grid gap-4 sm:grid-cols-2">
            {FEATURES.map((feature) => (
              <Card key={feature.title}>
                <CardHeader>
                  <CardTitle className="flex items-center gap-2">
                    <HugeiconsIcon icon={feature.icon} />
                    {feature.title}
                  </CardTitle>
                  <CardDescription>{feature.description}</CardDescription>
                </CardHeader>
              </Card>
            ))}
          </div>
        </section>

        <Separator />

        <section className="mx-auto grid w-full max-w-6xl gap-12 px-4 py-16 md:grid-cols-2 md:px-8">
          <div className="flex flex-col gap-8">
            <h2 className="text-2xl font-semibold tracking-tight">How it works</h2>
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
            <h2 className="text-2xl font-semibold tracking-tight">Commands</h2>
            <Table>
              <TableBody>
                {COMMANDS.map(([command, description]) => (
                  <TableRow key={command}>
                    <TableCell className="font-mono">{command}</TableCell>
                    <TableCell className="text-muted-foreground whitespace-normal">{description}</TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </div>
        </section>
      </main>

      <footer className="flex flex-wrap justify-between gap-2 border-t px-4 py-6 text-sm text-muted-foreground md:px-8">
        <span>{SITE.name}</span>
        <span>Not affiliated with Discord or Twitch.</span>
      </footer>
    </div>
  )
}
