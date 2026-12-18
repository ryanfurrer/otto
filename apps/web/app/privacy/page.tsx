"use client"

import type * as React from "react"
import Link from "next/link"
import { useConvexAuth, useQuery } from "convex/react"
import { api } from "@repo/backend/convex/_generated/api"

import { homeFor } from "@/components/app/mode"
import { SignInMenu } from "@/components/app/sign-in-menu"
import { SiteFooter } from "@/components/app/site-footer"
import { SiteHeader } from "@/components/app/site-header"
import { UserMenu } from "@/components/app/user-menu"
import { Button } from "@/components/ui/button"
import { ANALYTICS_ENABLED } from "@/lib/analytics"
import { SITE } from "@/lib/site"

/** What Otto's analytics counts and what it never does. Public, and linked from the landing page's footer. */
export default function PrivacyPage() {
  const { isAuthenticated } = useConvexAuth()
  const me = useQuery(api.users.me, isAuthenticated ? {} : "skip")

  return (
    <div className="flex min-h-svh flex-col">
      <title>{`Privacy (${SITE.name})`}</title>
      <SiteHeader>
        {isAuthenticated ? (
          <>
            <Button variant="ghost" render={<Link href={homeFor(me?.mode)} />}>
              Dashboard
            </Button>
            <UserMenu />
          </>
        ) : (
          <SignInMenu />
        )}
      </SiteHeader>

      <main className="mx-auto flex w-full max-w-5xl flex-1 flex-col gap-10 px-4 pt-10 pb-20 md:px-8 md:pt-14">
        <div className="flex flex-col gap-4">
          <h1 className="trim-y text-3xl font-semibold tracking-tight">Privacy</h1>
          <p className="max-w-prose text-pretty text-muted-foreground">
            What {SITE.name} counts to get better, and what it never collects. It&apos;s short because we keep very
            little.
          </p>
          {!ANALYTICS_ENABLED && (
            <p className="max-w-prose text-sm text-pretty text-muted-foreground">
              Analytics is off on this site right now, so the website isn&apos;t sending any of this.
            </p>
          )}
        </div>

        <Section title="What we count">
          <p>
            <strong className="font-medium">Page views.</strong> Pages are counted by type, like a server&apos;s
            trackers page, never by which server.
          </p>
          <p>
            <strong className="font-medium">Feature use.</strong> When someone creates a tracker, turns a setting on or
            copies a Server Hub link, we count that it happened. Not what it was called or who did it.
          </p>
          <p>
            <strong className="font-medium">Bot command totals.</strong> How often each command is used. Not which
            server, channel or person used it.
          </p>
        </Section>

        <Section title="How we keep it private">
          <p>
            No cookies. We use PostHog in cookieless mode, so nothing is stored in your browser for analytics.
            That&apos;s why there&apos;s no cookie banner.
          </p>
          <p>No personal details. We never send names, Discord usernames, emails or server names.</p>
          <p>
            If your browser sends Do Not Track or Global Privacy Control, the website doesn&apos;t load analytics at
            all.
          </p>
        </Section>

        <Section title="What we never collect">
          <p>No session replay. We don&apos;t record your screen, your clicks or what you type.</p>
          <p>No message content. What people write in Discord, and what you type in the dashboard, stays out of it.</p>
        </Section>

        <p className="max-w-prose text-pretty text-muted-foreground">
          <Link href="/" className="text-foreground underline underline-offset-4">
            Back to the home page
          </Link>
        </p>
      </main>

      {/* The brand pages' width, so the footer lines up with the text above it. */}
      <SiteFooter analyticsNote={false} className="max-w-5xl" />
    </div>
  )
}

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <section className="flex flex-col gap-6">
      <h2 className="trim-y text-lg font-semibold">{title}</h2>
      <div className="flex max-w-prose flex-col gap-4 text-pretty">{children}</div>
    </section>
  )
}
