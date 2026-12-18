"use client"

import * as React from "react"
import { useSignInWithDiscord } from "@convex-dev/auth/methods/discord/react"
import { api } from "@repo/backend/convex/_generated/api"
import { Icon } from "@/components/ui/icon"
import { ArrowDown01Icon, DiscordIcon } from "@hugeicons/core-free-icons"

import { MODE_HOME, type Mode } from "@/components/app/mode"
import { Button } from "@/components/ui/button"
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu"
import { Spinner } from "@/components/ui/spinner"
import { track } from "@/lib/analytics"

const CHOICES: { mode: Mode; title: string; description: string }[] = [
  {
    mode: "manage",
    title: "For server admins",
    description: "Set up trackers, alerts and summaries in servers you manage.",
  },
  {
    mode: "member",
    title: "For members",
    description: "Your ranks, saved messages and settings, across every server.",
  },
]

/**
 * The sign-in button. It opens a short menu: both choices are the same
 * Discord sign-in, and the choice only sets where you land. `here` signs in
 * and comes back to this page instead (on a Server Hub, say).
 */
export function SignInMenu({
  label = "Sign in",
  size,
  variant = "ghost",
  here = false,
}: {
  label?: string
  size?: React.ComponentProps<typeof Button>["size"]
  variant?: React.ComponentProps<typeof Button>["variant"]
  here?: boolean
}) {
  const { signIn } = useSignInWithDiscord(api.auth)
  const [pending, setPending] = React.useState(false)

  const go = async (path: string) => {
    setPending(true)
    track("sign_in_started", { from: "menu" })
    const result = await signIn({ redirectTo: `${window.location.origin}${path}` })
    if (result.status !== "redirect") setPending(false)
  }

  if (here) {
    return (
      <Button
        variant={variant}
        size={size}
        disabled={pending}
        onClick={() => void go(window.location.pathname + window.location.search)}
      >
        {pending ? <Spinner data-icon="inline-start" /> : <Icon icon={DiscordIcon} data-icon="inline-start" />}
        {label}
      </Button>
    )
  }

  return (
    <DropdownMenu>
      <DropdownMenuTrigger render={<Button variant={variant} size={size} disabled={pending} />}>
        {pending && <Spinner data-icon="inline-start" />}
        {label}
        <Icon icon={ArrowDown01Icon} data-icon="inline-end" />
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-72">
        {CHOICES.map((choice) => (
          <DropdownMenuItem
            key={choice.mode}
            className="flex-col items-start gap-0.5"
            onClick={() => void go(MODE_HOME[choice.mode])}
          >
            <span className="font-medium">{choice.title}</span>
            <span className="text-xs text-muted-foreground">{choice.description}</span>
          </DropdownMenuItem>
        ))}
      </DropdownMenuContent>
    </DropdownMenu>
  )
}
