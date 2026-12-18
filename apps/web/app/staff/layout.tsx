"use client"

import * as React from "react"
import Image from "next/image"
import Link from "next/link"
import { usePathname } from "next/navigation"
import { useConvexAuth, useQuery } from "convex/react"
import { useSignInWithUsernamePassword } from "@convex-dev/auth/methods/username-password/react"
import { api } from "@repo/backend/convex/_generated/api"
import { Icon } from "@/components/ui/icon"
import {
  Analytics01Icon,
  ArrowLeft01Icon,
  Clock01Icon,
  Home01Icon,
  SlidersHorizontalIcon,
  TaskDaily01Icon,
  ThumbsUpIcon,
  UserMultipleIcon,
} from "@hugeicons/core-free-icons"

import { AppShell, type NavGroup } from "@/components/app/app-shell"
import { useMode } from "@/components/app/mode"
import { SignInCard } from "@/components/app/sign-in-card"
import { StaffSetUpCard } from "@/components/app/staff-setup"
import { UserMenu } from "@/components/app/user-menu"
import { Alert, AlertDescription } from "@/components/ui/alert"
import { Button } from "@/components/ui/button"
import { Card, CardContent, CardFooter } from "@/components/ui/card"
import { Empty, EmptyContent, EmptyDescription, EmptyHeader, EmptyTitle } from "@/components/ui/empty"
import { Field, FieldDescription, FieldGroup, FieldLabel } from "@/components/ui/field"
import { Input } from "@/components/ui/input"
import { SidebarMenu, SidebarMenuButton, SidebarMenuItem } from "@/components/ui/sidebar"
import { Spinner } from "@/components/ui/spinner"
import { useLastPlace } from "@/lib/last-place"
import { BRAND, SITE } from "@/lib/site"

const TITLES: Record<string, string> = {
  "/staff": "Home",
  "/staff/limits": "Limits",
  "/staff/people": "Staff",
  "/staff/usage": "Usage",
  "/staff/ratings": "Ratings",
  "/staff/issues": "Issues",
  "/staff/audit": "Audit log",
}

const PLACE = "Otto staff"

const GROUPS: NavGroup[] = [
  {
    label: null,
    items: [
      { href: "/staff", label: "Home", icon: Home01Icon },
      { href: "/staff/limits", label: "Limits", icon: SlidersHorizontalIcon },
      { href: "/staff/people", label: "Staff", icon: UserMultipleIcon },
      { href: "/staff/usage", label: "Usage", icon: Analytics01Icon },
      { href: "/staff/ratings", label: "Ratings", icon: ThumbsUpIcon },
      { href: "/staff/issues", label: "Issues", icon: TaskDaily01Icon },
      { href: "/staff/audit", label: "Audit log", icon: Clock01Icon },
    ],
  },
]

/**
 * The Otto staff area: limits, staff and usage across every server. Signed
 * out, staff can use Discord or their email and password. The first visit
 * (signed in with Discord) sets the email and password.
 */
export default function StaffLayout({ children }: { children: React.ReactNode }) {
  const pathname = usePathname()
  const title = TITLES[pathname] ?? "Otto staff"
  const { isLoading, isAuthenticated } = useConvexAuth()
  const status = useQuery(api.staff.status, isAuthenticated ? {} : "skip")

  let gate: React.ReactNode = null
  if (isLoading) gate = <Spinner />
  else if (!isAuthenticated) gate = <StaffSignIn />
  else if (status === undefined) gate = <Spinner />
  else if (status === null) gate = <NotStaff />
  else if (!status.ready) gate = <StaffSetUpCard needsCode={status.needsCode} />

  if (gate) {
    return (
      <Frame>
        <title>Otto staff</title>
        {gate}
      </Frame>
    )
  }

  return (
    <AppShell
      mode="staff"
      place={PLACE}
      switcher={<StaffBrand />}
      footer={<BackToLastPlace />}
      groups={GROUPS}
      active={pathname}
      title={title}
    >
      <title>{`${title} (Otto staff)`}</title>
      <div className="mx-auto flex w-full max-w-4xl flex-col gap-6">{children}</div>
    </AppShell>
  )
}

/**
 * The top of the sidebar: Otto's logo and name, linking to the staff Home, with "Staff" after it as a plain
 * label. It's one line of text so "Staff", which is smaller, sits on Otto's baseline; the logo is lifted so
 * its middle is on the middle of Otto's capitals.
 */
function StaffBrand() {
  return (
    <div className="flex h-12 items-center px-2">
      <p className="text-sm leading-none">
        <Link href="/staff" aria-label={`${SITE.name} staff home`} className="font-medium">
          <Image
            src={BRAND.logo}
            alt=""
            width={28}
            height={28}
            className="me-2.5 inline-block [vertical-align:calc(0.5cap-14px)]"
          />
          {SITE.name}
        </Link>
        <span className="ms-2 text-xs text-muted-foreground">Staff</span>
      </p>
    </div>
  )
}

/** The way out, at the bottom of the sidebar: wherever you came from, or your servers. */
function BackToLastPlace() {
  const last = useLastPlace(PLACE)
  return (
    <SidebarMenu>
      <SidebarMenuItem>
        <SidebarMenuButton className="text-muted-foreground" render={<Link href={last?.href ?? "/servers"} />}>
          <Icon icon={ArrowLeft01Icon} />
          <span className="truncate">{last ? `Back to ${last.label}` : "Your servers"}</span>
        </SidebarMenuButton>
      </SidebarMenuItem>
    </SidebarMenu>
  )
}

/** The page around sign-in and setup: member grays, centered, with the account menu when signed in. */
function Frame({ children }: { children: React.ReactNode }) {
  useMode("staff")
  const { isAuthenticated } = useConvexAuth()
  return (
    <div data-mode="member" className="relative flex min-h-svh items-center justify-center bg-background px-4 py-10">
      {isAuthenticated && (
        <div className="absolute top-3 right-4">
          <UserMenu />
        </div>
      )}
      {children}
    </div>
  )
}

function NotStaff() {
  return (
    <Empty>
      <EmptyHeader>
        <EmptyTitle>This is for Otto staff</EmptyTitle>
        <EmptyDescription>
          Your account isn&apos;t on Otto&apos;s staff. If you should be, ask an admin or Otto&apos;s owner to add you.
        </EmptyDescription>
      </EmptyHeader>
      <EmptyContent>
        <Button variant="outline" render={<Link href="/servers" />}>
          Back to your servers
        </Button>
      </EmptyContent>
    </Empty>
  )
}

function signInError(error: string, retryAfterMs?: number) {
  switch (error) {
    case "INVALID_CREDENTIALS":
    case "USER_NOT_FOUND":
      return "That email and password don't match."
    case "RATE_LIMITED": {
      const seconds = Math.max(1, Math.ceil((retryAfterMs ?? 60_000) / 1000))
      return `Too many tries. Wait ${seconds} ${seconds === 1 ? "second" : "seconds"} and try again.`
    }
    default:
      return "Couldn't sign in. Please try again."
  }
}

function StaffSignIn() {
  const { signIn, pending } = useSignInWithUsernamePassword(api.auth)
  const [email, setEmail] = React.useState("")
  const [password, setPassword] = React.useState("")
  const [error, setError] = React.useState<string | null>(null)

  return (
    <div className="flex w-full max-w-sm flex-col gap-4">
      <SignInCard title="Otto staff" description="Sign in with Discord, or with the email and password you set up." />
      <Card>
        <form
          onSubmit={async (event) => {
            event.preventDefault()
            setError(null)
            const result = await signIn({ username: email.trim().toLowerCase(), password })
            if (result.status === "complete") return
            const userError = result.userError
            setError(signInError(userError.error, "retryAfterMs" in userError ? userError.retryAfterMs : undefined))
          }}
        >
          <CardContent>
            <FieldGroup>
              <Field>
                <FieldLabel htmlFor="staff-email">Email</FieldLabel>
                <Input
                  id="staff-email"
                  name="username"
                  type="email"
                  autoComplete="username"
                  required
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  disabled={pending}
                />
              </Field>
              <Field>
                <FieldLabel htmlFor="staff-password">Password</FieldLabel>
                <Input
                  id="staff-password"
                  name="password"
                  type="password"
                  autoComplete="current-password"
                  required
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  disabled={pending}
                />
                <FieldDescription>
                  After 5 wrong tries, wait a minute between tries. Forgot it? Sign in with Discord, or ask an admin
                  for a new setup code.
                </FieldDescription>
              </Field>
              {error && (
                <Alert variant="destructive">
                  <AlertDescription>{error}</AlertDescription>
                </Alert>
              )}
            </FieldGroup>
          </CardContent>
          <CardFooter className="mt-6">
            <Button type="submit" className="w-full" disabled={pending}>
              {pending && <Spinner data-icon="inline-start" />}
              Sign in
            </Button>
          </CardFooter>
        </form>
      </Card>
    </div>
  )
}
