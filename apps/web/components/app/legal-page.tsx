import type * as React from "react"
import Link from "next/link"

import { TEXT_LINK } from "@/components/app/links"
import { PageBarFrame } from "@/components/app/page-bar"
import { PublicHeader } from "@/components/app/public-header"
import { SECTION_SCROLL_MARGIN } from "@/components/app/section-scroll-margin"
import { SectionNavLayout } from "@/components/app/section-nav"
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card"
import { SITE } from "@/lib/site"

const FOOTER_LINK = "underline-offset-4 transition-colors hover:text-foreground hover:underline"

/**
 * A section of a legal page. Its `id` is the anchor the section nav links to. `label` is a shorter name
 * for the nav when the title is long.
 */
export type LegalSectionInfo = { id: string; title: string; label?: string }

/**
 * Terms of Service and Privacy Policy, laid out like Settings: the title and date over a sticky list of
 * sections beside the text on wide screens, and tabs under the top bar on phones (`SectionNavLayout`).
 * Links to the other legal pages sit at the bottom. Public and rendered on the server, so Discord's
 * checks (and anyone signed out) can read them.
 */
export function LegalPage({
  title,
  intro,
  updated,
  sections,
  children,
}: {
  title: string
  intro: React.ReactNode
  /** When the text last changed, like "December 18, 2026". */
  updated: string
  sections: LegalSectionInfo[]
  children: React.ReactNode
}) {
  return (
    <div className="flex min-h-svh flex-col">
      <PageBarFrame header={<PublicHeader />}>
        <main className="mx-auto flex w-full max-w-4xl flex-1 flex-col gap-10 px-4 pt-10 pb-20 md:px-8 md:pt-14">
          <div className="flex flex-col gap-4">
            <h1 className="trim-y text-3xl font-semibold tracking-tight">{title}</h1>
            <p className="max-w-prose text-sm text-pretty text-muted-foreground">{intro}</p>
            <p className="text-sm text-muted-foreground">Last updated {updated}</p>
          </div>

          <SectionNavLayout sections={sections.map((s) => ({ id: s.id, label: s.label ?? s.title }))}>
            {children}
          </SectionNavLayout>
        </main>
      </PageBarFrame>

      <footer className="border-t text-sm text-muted-foreground">
        <div className="mx-auto flex w-full max-w-4xl flex-wrap justify-between gap-x-6 gap-y-3 px-4 py-6 md:px-8">
          <span className="flex flex-wrap gap-x-4 gap-y-2">
            <Link href="/" className={FOOTER_LINK}>
              {SITE.name}
            </Link>
            <Link href="/terms" className={FOOTER_LINK}>
              Terms
            </Link>
            <Link href="/privacy" className={FOOTER_LINK}>
              Privacy
            </Link>
            <Link href="/brand" className={FOOTER_LINK}>
              Brand
            </Link>
          </span>
          <span>Not affiliated with Discord, Twitch or YouTube.</span>
        </div>
      </footer>
    </div>
  )
}

/** One section: a plain card like Settings', with its heading (an h2) over the text at a readable width. */
export function LegalSection({ id, title, children }: LegalSectionInfo & { children: React.ReactNode }) {
  return (
    <Card variant="plain" id={id} role="region" aria-labelledby={`${id}-title`} className={SECTION_SCROLL_MARGIN}>
      <CardHeader>
        <CardTitle id={`${id}-title`} role="heading" aria-level={2}>
          {title}
        </CardTitle>
      </CardHeader>
      <CardContent className="flex max-w-prose flex-col gap-4 text-pretty">{children}</CardContent>
    </Card>
  )
}

/** A bulleted list inside a section. */
export function LegalList({ children }: { children: React.ReactNode }) {
  return <ul className="flex list-disc flex-col gap-2 ps-5 marker:text-muted-foreground">{children}</ul>
}

/** A short bold lead-in, like "Trackers." at the start of a paragraph or list item. */
export function Lead({ children }: { children: React.ReactNode }) {
  return <strong className="font-medium">{children} </strong>
}

/** A link inside legal text. */
export function LegalLink({ href, children }: { href: string; children: React.ReactNode }) {
  const external = href.startsWith("http")
  const mail = href.startsWith("mailto:")
  return mail ? (
    <a href={href} className={TEXT_LINK}>
      {children}
    </a>
  ) : external ? (
    <a href={href} target="_blank" rel="noreferrer" className={TEXT_LINK}>
      {children}
    </a>
  ) : (
    <Link href={href} className={TEXT_LINK}>
      {children}
    </Link>
  )
}

/** A mailto link to the address people can write to, for questions and deletion requests. */
export function ContactEmail() {
  return <LegalLink href="mailto:ryandotfurrer@gmail.com">ryandotfurrer@gmail.com</LegalLink>
}
