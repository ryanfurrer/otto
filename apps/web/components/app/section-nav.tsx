"use client"

import * as React from "react"

import { PageBar } from "@/components/app/app-shell"
import { ScrollRow } from "@/components/app/scroll-row"
import { cn } from "@/lib/utils"

export type Section = { id: string; label: string }

export { SECTION_SCROLL_MARGIN } from "@/components/app/section-scroll-margin"

/**
 * A long settings-style page with a link to each of its cards: a sticky list beside
 * the cards on wide screens, and tabs under the top bar on phones. Each section's `id`
 * must be on an element in `children`, with `SECTION_SCROLL_MARGIN`.
 */
export function SectionNavLayout({
  sections,
  className,
  children,
}: {
  sections: Section[]
  className?: string
  children: React.ReactNode
}) {
  return (
    <div className={cn("grid gap-6 lg:grid-cols-[10rem_1fr]", className)}>
      <SectionNav sections={sections} />
      <div className="flex min-w-0 flex-col gap-10">{children}</div>
    </div>
  )
}

/** Briefly outline the card a section link jumped to, so it's clear which one it is. */
function flash(id: string) {
  const el = document.getElementById(id)
  if (!el || window.matchMedia("(prefers-reduced-motion: reduce)").matches) return
  el.animate(
    [
      { outline: "2px solid var(--primary)", outlineOffset: "4px" },
      { outline: "2px solid transparent", outlineOffset: "4px" },
    ],
    // Starts once the jump has scrolled it into view.
    { duration: 1200, delay: 150, easing: "ease-out" }
  )
}

/**
 * Links to each card, highlighting the one in view. Wide screens get a list
 * beside the cards; narrower ones get a tab bar that sticks to the top.
 */
function SectionNav({ sections }: { sections: Section[] }) {
  const [active, setActive] = React.useState(sections[0]?.id)
  /** A tapped section stays chosen while the page jumps to it. */
  const chosen = React.useRef<ReturnType<typeof setTimeout> | undefined>(undefined)
  /**
   * The last section tapped. It stays highlighted while it's near the top of the window, even if a short
   * card lets the next one cross the line too, or the page runs out of scroll before it reaches the top.
   */
  const tapped = React.useRef<string | undefined>(undefined)
  const ids = sections.map((s) => s.id).join(",")

  // The section in view: the last one whose top has crossed a line 30% down the window. At the top of the
  // page it's the first; once the page can't scroll any further, the last.
  React.useEffect(() => {
    const list = ids.split(",")
    let frame = 0
    const topOf = (id: string) => document.getElementById(id)?.getBoundingClientRect().top
    const update = () => {
      frame = 0
      const page = document.scrollingElement
      if (chosen.current || !page) return
      // Never above the sticky bars and a card's scroll margin, so a card you jumped to counts as in view.
      const line = Math.max(window.innerHeight * 0.3, 128)
      const atBottom = page.scrollTop + page.clientHeight >= page.scrollHeight - 2
      let current = list[0]
      if (page.scrollTop > 0) {
        for (const id of list) {
          const top = topOf(id)
          if (top !== undefined && top <= line) current = id
        }
        if (atBottom) current = list[list.length - 1]
      }
      const mark = tapped.current
      if (mark) {
        const top = topOf(mark)
        if (top !== undefined && top >= 0 && top <= (atBottom ? page.clientHeight : line)) current = mark
        else tapped.current = undefined
      }
      setActive(current)
    }
    const onScroll = () => {
      if (!frame) frame = requestAnimationFrame(update)
    }
    onScroll()
    window.addEventListener("scroll", onScroll, { passive: true })
    window.addEventListener("resize", onScroll)
    return () => {
      cancelAnimationFrame(frame)
      clearTimeout(chosen.current)
      window.removeEventListener("scroll", onScroll)
      window.removeEventListener("resize", onScroll)
    }
  }, [ids])

  const go = (id: string) => {
    tapped.current = id
    clearTimeout(chosen.current)
    chosen.current = setTimeout(() => (chosen.current = undefined), 800)
    setActive(id)
    flash(id)
  }

  return (
    <>
      <PageBar>
        <nav aria-label="Sections" className="min-w-0 border-b bg-background px-4 md:px-6 lg:hidden">
          <ScrollRow activeKey={active}>
            <ul className="flex gap-5">
              {sections.map((s) => (
                <li key={s.id} className="flex-none">
                  <a
                    href={`#${s.id}`}
                    aria-current={active === s.id ? "location" : undefined}
                    onClick={() => go(s.id)}
                    className={cn(
                      "block py-3 text-sm whitespace-nowrap text-muted-foreground hover:text-foreground",
                      active === s.id && "text-foreground shadow-[inset_0_-2px_0_var(--primary)]"
                    )}
                  >
                    {s.label}
                  </a>
                </li>
              ))}
            </ul>
          </ScrollRow>
        </nav>
      </PageBar>
      <nav aria-label="Sections" className="hidden lg:block">
        <ul className="sticky top-20 flex flex-col">
          {sections.map((s) => (
            <li key={s.id}>
              <a
                href={`#${s.id}`}
                aria-current={active === s.id ? "location" : undefined}
                onClick={() => go(s.id)}
                className={cn(
                  "block border-s-2 px-3 py-1.5 text-sm text-muted-foreground hover:text-foreground",
                  active === s.id ? "border-primary bg-muted/50 text-foreground" : "border-transparent"
                )}
              >
                {s.label}
              </a>
            </li>
          ))}
        </ul>
      </nav>
    </>
  )
}
