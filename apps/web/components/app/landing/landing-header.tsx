"use client"

import * as React from "react"
import Link from "next/link"
import { ArrowUpRight01Icon, GithubIcon, Menu01Icon } from "@hugeicons/core-free-icons"

import { SignInMenu } from "@/components/app/sign-in-menu"
import { SiteHeader } from "@/components/app/site-header"
import { UserMenu } from "@/components/app/user-menu"
import { Button } from "@/components/ui/button"
import { Icon } from "@/components/ui/icon"
import { Separator } from "@/components/ui/separator"
import { Sheet, SheetContent, SheetHeader, SheetTitle, SheetTrigger } from "@/components/ui/sheet"
import { SITE } from "@/lib/site"

const LINKS = [
  { href: "#features", label: "Features" },
  { href: "/brand", label: "Brand" },
] as const

/**
 * The home page's top bar: the logo, links to the features, the brand guide
 * and the code, and sign-in (or the dashboard, once signed in). It sticks as
 * the page scrolls. On phones the links move into a menu, and sign-in stays
 * in the bar.
 */
export function LandingHeader({ signedIn, dashboard }: { signedIn: boolean; dashboard: string }) {
  const [open, setOpen] = React.useState(false)

  return (
    <SiteHeader className="sticky top-0 z-40 bg-background/85 supports-backdrop-filter:backdrop-blur">
      <div className="hidden items-center gap-1 md:flex">
        {LINKS.map((link) => (
          <Button key={link.href} variant="ghost" render={<Link href={link.href} />}>
            {link.label}
          </Button>
        ))}
        <Button variant="ghost" render={<a href={SITE.github} target="_blank" rel="noreferrer" />}>
          <Icon icon={GithubIcon} data-icon="inline-start" />
          GitHub
        </Button>
        <Separator orientation="vertical" className="mx-2 h-5 self-center" />
      </div>

      {signedIn ? (
        <>
          <Button variant="ghost" render={<Link href={dashboard} />}>
            Dashboard
          </Button>
          <UserMenu />
        </>
      ) : (
        <SignInMenu />
      )}

      <Sheet open={open} onOpenChange={setOpen}>
        <SheetTrigger render={<Button variant="ghost" size="icon" className="md:hidden" aria-label="Open menu" />}>
          <Icon icon={Menu01Icon} />
        </SheetTrigger>
        <SheetContent side="right">
          <SheetHeader>
            <SheetTitle>{SITE.name}</SheetTitle>
          </SheetHeader>
          <nav className="flex flex-col gap-1 px-4">
            {LINKS.map((link) => (
              <Button
                key={link.href}
                variant="ghost"
                className="justify-start"
                render={<Link href={link.href} onClick={() => setOpen(false)} />}
              >
                {link.label}
              </Button>
            ))}
            <Button
              variant="ghost"
              className="justify-start"
              render={<a href={SITE.github} target="_blank" rel="noreferrer" onClick={() => setOpen(false)} />}
            >
              <Icon icon={GithubIcon} data-icon="inline-start" />
              GitHub
              <Icon icon={ArrowUpRight01Icon} data-icon="inline-end" className="ms-auto text-muted-foreground" />
            </Button>
          </nav>
        </SheetContent>
      </Sheet>
    </SiteHeader>
  )
}
