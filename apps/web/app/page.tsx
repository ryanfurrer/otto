"use client"

import type * as React from "react"
import Image from "next/image"
import Link from "next/link"
import { useConvexAuth, useQuery } from "convex/react"
import { api } from "@repo/backend/convex/_generated/api"
import {
  ArrowRight01Icon,
  BubbleChatQuestionIcon,
  ChatBotIcon,
  DashboardSquare01Icon,
  DiscordIcon,
  GithubIcon,
  Globe02Icon,
  Idea01Icon,
  UserIcon,
} from "@hugeicons/core-free-icons"

import { AddOttoButton } from "@/components/app/add-otto"
import { FeatureTabs } from "@/components/app/landing/feature-tabs"
import { LandingHeader } from "@/components/app/landing/landing-header"
import { ReactionDemo } from "@/components/app/landing/reaction-demo"
import { TEXT_LINK } from "@/components/app/links"
import { homeFor } from "@/components/app/mode"
import { SignInMenu } from "@/components/app/sign-in-menu"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Card, CardDescription, CardHeader, CardTitle } from "@/components/ui/card"
import { Icon } from "@/components/ui/icon"
import { Separator } from "@/components/ui/separator"
import { ANALYTICS_ENABLED } from "@/lib/analytics/config"
import { BRAND, CREATOR, SITE } from "@/lib/site"

/** Smaller features, under the tabs. */
const MORE: { icon: React.ComponentProps<typeof Icon>["icon"]; title: string; body: string }[] = [
  {
    icon: Globe02Icon,
    title: "A Server Hub for members",
    body: "Every server gets a page with its leaderboards and most-used reactions. The server chooses who can see it.",
  },
  {
    icon: UserIcon,
    title: "Your own place",
    body: "Members sign in to see their ranks across every server, their saved messages and their settings.",
  },
  {
    icon: DashboardSquare01Icon,
    title: "A dashboard for managers",
    body: "Everything works from slash commands and the web. Choose who can manage Otto, and see every change in the audit log.",
  },
  {
    icon: BubbleChatQuestionIcon,
    title: "Help where you need it",
    body: "Say @Otto help in any server, or use /help, to see what Otto does there.",
  },
  {
    icon: Idea01Icon,
    title: "Feedback that gets read",
    body: "Say @Otto bug: or @Otto idea:, or use /feedback. It goes straight to the people who make Otto.",
  },
  {
    icon: ChatBotIcon,
    title: "Ask Otto",
    body: "Describe what you want, like a tracker or a live alert, and Otto drafts it for you to check and save.",
  },
]

const STEPS = [
  {
    title: "Add Otto",
    body: "Invite it to a server you manage. It sets itself up with a couple of starter trackers.",
  },
  {
    title: "Make it yours",
    body: "Create trackers with your server's own emoji, follow your streamers, and choose who can manage Otto.",
  },
  {
    title: "Watch it work",
    body: "Leaderboards fill up as people react. Check them with a slash command, on the dashboard, or on your Server Hub.",
  },
]

const SECTION = "mx-auto flex w-full max-w-6xl flex-col gap-10 px-4 py-16 md:px-8 md:py-24"
const FOOTER_LINK = "underline-offset-4 transition-colors hover:text-foreground hover:underline"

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
      <LandingHeader signedIn={isAuthenticated} dashboard={dashboard} />

      <main className="flex flex-1 flex-col">
        {/* Hero, with a soft glow in the mascot's mauve behind it. */}
        <div className="bg-[radial-gradient(ellipse_at_top_left,#c7a5cb4d,transparent_55%)] dark:bg-[radial-gradient(ellipse_at_top_left,#c7a5cb3d,transparent_55%)]">
          <section className="mx-auto grid w-full max-w-6xl items-center gap-12 px-4 py-16 md:grid-cols-2 md:px-8 md:py-24">
            <div className="flex flex-col gap-6">
              <div className="flex items-center gap-4">
                <Image src={BRAND.logo} alt={`${SITE.name}, the mascot`} width={80} height={80} priority />
                {/* Raised like a picked tab in light mode, and bordered in dark, so it stands out from the glow. */}
                <Badge
                  variant="secondary"
                  className="border-border bg-background shadow-xs dark:bg-secondary dark:shadow-none"
                >
                  Discord bot
                </Badge>
              </div>
              <h1 className="text-4xl font-semibold tracking-tight text-balance md:text-5xl">
                The friendly bot that celebrates your community.
              </h1>
              <p className="max-w-prose text-lg text-pretty text-muted-foreground">
                {SITE.name} turns reactions and inside jokes into leaderboards, posts when your streamers go live, and
                keeps everyone caught up. Set it up with slash commands or right here on the web.
              </p>
              {actions}
              <p className="text-sm text-muted-foreground">Works the moment it joins your server. No setup required.</p>
            </div>
            <ReactionDemo />
          </section>
        </div>

        <Separator />

        {/* Features */}
        <section id="features" className={`${SECTION} scroll-mt-14`}>
          <div className="flex flex-col gap-3">
            <h2 className="text-3xl font-semibold tracking-tight">What {SITE.name} does</h2>
            <p className="max-w-prose text-pretty text-muted-foreground">
              Everything works from Discord and from the dashboard. Pick a feature to see it in action.
            </p>
          </div>
          <FeatureTabs />
        </section>

        <Separator />

        <section className={SECTION}>
          <h2 className="text-2xl font-semibold tracking-tight">And a few more things</h2>
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {MORE.map((item) => (
              <Card key={item.title}>
                <CardHeader>
                  <CardTitle className="flex flex-wrap items-center gap-2">
                    <Icon icon={item.icon} />
                    {item.title}
                  </CardTitle>
                  <CardDescription>{item.body}</CardDescription>
                </CardHeader>
              </Card>
            ))}
          </div>
        </section>

        <Separator />

        {/* How to start, and the closing call to action */}
        <section className={`${SECTION} md:grid md:grid-cols-2 md:gap-12`}>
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
                    <span className="text-pretty text-muted-foreground">{step.body}</span>
                  </div>
                </li>
              ))}
            </ol>
          </div>
          <div className="flex flex-col items-start gap-6 border bg-muted/40 p-6 md:p-8">
            <Image src={BRAND.logo} alt="" width={56} height={56} />
            <div className="flex flex-col gap-2">
              <h2 className="text-2xl font-semibold tracking-tight">Bring {SITE.name} to your server</h2>
              <p className="text-pretty text-muted-foreground">
                Add it to a server you manage and it starts counting right away.
              </p>
            </div>
            {actions}
            <p className="text-sm text-pretty text-muted-foreground">
              Curious how it works?{" "}
              <a href={SITE.github} target="_blank" rel="noreferrer" className={TEXT_LINK}>
                The code is on GitHub
              </a>
              .
            </p>
          </div>
        </section>
      </main>

      <footer className="border-t">
        <div className="mx-auto flex w-full max-w-6xl flex-col gap-6 px-4 py-8 text-sm text-muted-foreground md:flex-row md:items-center md:justify-between md:px-8">
          <div className="flex flex-wrap items-center gap-x-6 gap-y-3">
            <span className="flex items-center gap-2 font-medium text-foreground">
              <Image src={BRAND.logo} alt="" width={24} height={24} />
              {SITE.name}
            </span>
            <Link href="#features" className={FOOTER_LINK}>
              Features
            </Link>
            <Link href="/brand" className={FOOTER_LINK}>
              Brand
            </Link>
            <Link href="/terms" className={FOOTER_LINK}>
              Terms
            </Link>
            <Link href="/privacy" className={FOOTER_LINK}>
              Privacy
            </Link>
            <a
              href={SITE.github}
              target="_blank"
              rel="noreferrer"
              className={`flex items-center gap-1.5 ${FOOTER_LINK}`}
            >
              <Icon icon={GithubIcon} className="size-4" />
              GitHub
            </a>
          </div>
          <div className="flex flex-col gap-1 md:items-end">
            {CREATOR.url && (
              <span>
                Made by{" "}
                <a href={CREATOR.url} target="_blank" rel="noreferrer" className={`text-foreground ${FOOTER_LINK}`}>
                  {CREATOR.name}
                </a>
              </span>
            )}
            <span>Not affiliated with Discord, Twitch or YouTube.</span>
          </div>
        </div>
        {ANALYTICS_ENABLED && (
          <p className="mx-auto w-full max-w-6xl px-4 pb-8 text-sm text-pretty text-muted-foreground md:px-8">
            We count page visits and how features get used, to make {SITE.name} better. No cookies, no personal details,
            and we skip browsers that ask not to be tracked.{" "}
            <Link href="/privacy#analytics" className={`whitespace-nowrap ${FOOTER_LINK}`}>
              What we count
            </Link>
          </p>
        )}
      </footer>
    </div>
  )
}
