"use client"

import * as React from "react"
import { useSearchParams } from "next/navigation"

import { LineTabsRow } from "@/components/app/line-tabs"
import { PageBar } from "@/components/app/page-bar"
import { SECTION_SCROLL_MARGIN } from "@/components/app/section-scroll-margin"
import { Tabs, TabsContent } from "@/components/ui/tabs"
import { cn } from "@/lib/utils"

export type PageTab = { value: string; label: string; content: React.ReactNode }

type ReportUnsaved = (formId: string, unsaved: boolean) => void
const ReportUnsavedContext = React.createContext<ReportUnsaved | null>(null)

/** Marks the form's tab while it has unsaved changes. Does nothing on a page without `PageTabs`. */
export function useMarkTabUnsaved(unsaved: boolean) {
  const report = React.useContext(ReportUnsavedContext)
  const formId = React.useId()
  React.useEffect(() => {
    if (!unsaved) return
    report?.(formId, true)
    return () => report?.(formId, false)
  }, [report, formId, unsaved])
}

/**
 * A settings page split into tabs, in the bar under the top bar. The tab is in the URL (`?tab=ai`), and a
 * link to anything inside a tab by its id (`settings#ai-answers`) opens that tab and scrolls to it. Every
 * tab stays mounted, so unsaved changes are still there after a look at another tab.
 */
export function PageTabs({
  tabs,
  centered = false,
  "aria-label": ariaLabel,
}: {
  tabs: readonly PageTab[]
  /** For an area whose pages sit in a centered column (Account settings), so the tabs line up with it. */
  centered?: boolean
  "aria-label": string
}) {
  const searchParams = useSearchParams()
  const [chosen, setChosen] = React.useState(() => searchParams.get("tab"))
  const active = tabs.find((tab) => tab.value === chosen)?.value ?? tabs[0].value
  const content = React.useRef<HTMLDivElement>(null)
  const [unsavedForms, setUnsavedForms] = React.useState<ReadonlyMap<string, string>>(new Map())
  const unsavedTabs = new Set(unsavedForms.values())

  const report = React.useCallback((formId: string, tab: string | null) => {
    setUnsavedForms((forms) => {
      const next = new Map(forms)
      if (tab) next.set(formId, tab)
      else next.delete(formId)
      return next
    })
  }, [])

  // Next.js gives new search params when its own links change the URL, a new #hash included, but not when the
  // browser follows a plain #hash link. Which tab holds the hash's element is only known from the page itself,
  // and it has to be showing before the first paint.
  React.useLayoutEffect(() => {
    let frame = 0
    const followUrl = () => {
      const target = document.getElementById(decodeURIComponent(window.location.hash.slice(1)))
      const holder = target?.closest<HTMLElement>("[data-page-tab]")?.dataset.pageTab
      setChosen(holder ?? searchParams.get("tab"))
      if (holder) frame = requestAnimationFrame(() => target?.scrollIntoView())
    }
    followUrl()
    window.addEventListener("hashchange", followUrl)
    return () => {
      cancelAnimationFrame(frame)
      window.removeEventListener("hashchange", followUrl)
    }
  }, [searchParams])

  const select = (value: string) => {
    setChosen(value)
    const url = new URL(window.location.href)
    url.hash = ""
    if (value === tabs[0].value) url.searchParams.delete("tab")
    else url.searchParams.set("tab", value)
    window.history.replaceState(null, "", url)
    requestAnimationFrame(() => {
      if (content.current && content.current.getBoundingClientRect().top < 0) content.current.scrollIntoView()
    })
  }

  return (
    <Tabs value={active} onValueChange={(value) => select(value as string)}>
      <PageBar>
        {/* PageBar renders this outside Tabs, so it repeats the group and orientation the tabs are styled by. */}
        <div data-orientation="horizontal" className="group/tabs min-w-0 border-b bg-background px-4 pt-1.5 md:px-6">
          <div className={cn(centered && "mx-auto max-w-4xl")}>
            <LineTabsRow
              aria-label={ariaLabel}
              value={active}
              tabs={tabs.map(({ value, label }) => ({
                value,
                label: unsavedTabs.has(value) ? <UnsavedLabel>{label}</UnsavedLabel> : label,
              }))}
            />
          </div>
        </div>
      </PageBar>
      <div ref={content} className={SECTION_SCROLL_MARGIN}>
        {tabs.map((tab) => (
          <TabsContent
            key={tab.value}
            value={tab.value}
            keepMounted
            data-page-tab={tab.value}
            className={cn("flex flex-col gap-10", tab.value !== active && "hidden")}
          >
            <TabForms tab={tab.value} report={report}>
              {tab.content}
            </TabForms>
          </TabsContent>
        ))}
      </div>
    </Tabs>
  )
}

function TabForms({
  tab,
  report,
  children,
}: {
  tab: string
  report: (formId: string, tab: string | null) => void
  children: React.ReactNode
}) {
  const reportForm = React.useCallback<ReportUnsaved>(
    (formId, unsaved) => report(formId, unsaved ? tab : null),
    [report, tab]
  )
  return <ReportUnsavedContext.Provider value={reportForm}>{children}</ReportUnsavedContext.Provider>
}

function UnsavedLabel({ children }: { children: React.ReactNode }) {
  return (
    <span className="relative">
      {children}
      <span className="sr-only">, unsaved changes</span>
      <span aria-hidden className="absolute -end-2 top-0.5 size-1.5 rounded-full bg-primary" />
    </span>
  )
}
