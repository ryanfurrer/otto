import type * as React from "react"
import Link from "next/link"

import { PublicHeader } from "@/components/app/public-header"
import { TEXT_LINK } from "@/components/app/links"
import { SITE } from "@/lib/site"

const FOOTER_LINK = "underline-offset-4 transition-colors hover:text-foreground hover:underline"

/** A section of a legal page. Its `id` is the anchor the contents list links to. */
export type LegalSectionInfo = { id: string; title: string }

/**
 * Terms of Service and Privacy Policy: a readable column of text under the public top bar, with the
 * date it last changed, a list of its sections, and links to the other legal page at the bottom.
 * Public and rendered on the server, so Discord's checks (and anyone signed out) can read them.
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
      <PublicHeader />

      <main className="mx-auto flex w-full max-w-3xl flex-1 flex-col gap-10 px-4 pt-10 pb-20 md:px-8 md:pt-14">
        <div className="flex flex-col gap-4">
          <h1 className="trim-y text-3xl font-semibold tracking-tight">{title}</h1>
          <p className="max-w-prose text-pretty text-muted-foreground">{intro}</p>
          <p className="text-sm text-muted-foreground">Last updated {updated}</p>
        </div>

        <nav aria-label="On this page" className="flex flex-col gap-3 border-y py-6">
          <h2 className="trim-y text-sm font-medium">On this page</h2>
          <ol className="flex flex-col gap-2 text-sm text-muted-foreground">
            {sections.map((section) => (
              <li key={section.id}>
                <a href={`#${section.id}`} className={FOOTER_LINK}>
                  {section.title}
                </a>
              </li>
            ))}
          </ol>
        </nav>

        {children}
      </main>

      <footer className="border-t text-sm text-muted-foreground">
        <div className="mx-auto flex w-full max-w-3xl flex-wrap justify-between gap-x-6 gap-y-3 px-4 py-6 md:px-8">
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

/** One section: an h2 and its paragraphs and lists, at a readable width. */
export function LegalSection({ id, title, children }: LegalSectionInfo & { children: React.ReactNode }) {
  return (
    <section id={id} aria-labelledby={`${id}-title`} className="flex scroll-mt-6 flex-col gap-6">
      <h2 id={`${id}-title`} className="trim-y text-lg font-semibold">
        {title}
      </h2>
      <div className="flex max-w-prose flex-col gap-4 text-pretty">{children}</div>
    </section>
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
  return external ? (
    <a href={href} target="_blank" rel="noreferrer" className={TEXT_LINK}>
      {children}
    </a>
  ) : (
    <Link href={href} className={TEXT_LINK}>
      {children}
    </Link>
  )
}
