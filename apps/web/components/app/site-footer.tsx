import Link from "next/link"
import { cn } from "cn"

import { ANALYTICS_ENABLED } from "@/lib/analytics"
import { SITE } from "@/lib/site"

const LINK = "underline-offset-4 hover:text-foreground hover:underline"

/**
 * The footer on public pages: the landing page and Privacy. While analytics
 * is on, it says so in one line that links to the privacy page. The privacy
 * page leaves that line out (`analyticsNote={false}`), since it's the page
 * the line points to. `className` goes on the inner row, so a page can give it
 * its own max width and the footer lines up with the page's text.
 */
export function SiteFooter({ analyticsNote = true, className }: { analyticsNote?: boolean; className?: string }) {
  return (
    <footer className="border-t text-sm text-muted-foreground">
      <div className={cn("mx-auto flex w-full flex-wrap justify-between gap-2 px-4 py-6 md:px-8", className)}>
        <span className="flex gap-4">
          <span>{SITE.name}</span>
          <Link href="/brand" className={LINK}>
            Brand
          </Link>
          <Link href="/privacy" className={LINK}>
            Privacy
          </Link>
        </span>
        <span>Not affiliated with Discord, Twitch or YouTube.</span>
        {ANALYTICS_ENABLED && analyticsNote && (
          <p className="basis-full text-pretty">
            We count page visits and how features get used, to make {SITE.name} better. No cookies, no personal details,
            and we skip browsers that ask not to be tracked.{" "}
            <Link href="/privacy" className="whitespace-nowrap underline underline-offset-4 hover:text-foreground">
              What we count
            </Link>
          </p>
        )}
      </div>
    </footer>
  )
}
