"use client"

import * as React from "react"
import { useSignInWithDiscord } from "@convex-dev/auth/methods/discord/react"
import { api } from "@repo/backend/convex/_generated/api"

import { reportError, track } from "@/lib/analytics"

export const SIGN_IN_FAILED = { title: "Couldn't sign in", description: "Discord sign-in didn't start. Try again." }

/** Starts Discord sign-in. `start` resolves to false when it couldn't, so the caller can show `SIGN_IN_FAILED`. */
export function useDiscordSignIn(from: "card" | "menu" | "hub") {
  const { signIn } = useSignInWithDiscord(api.auth)
  const [pending, setPending] = React.useState(false)

  const start = async (redirectTo?: string) => {
    setPending(true)
    track("sign_in_started", { from })
    const result = await signIn(redirectTo ? { redirectTo } : undefined)
    if (result.status === "redirect") return true
    reportError("Discord sign-in failed to start", new Error(`Sign-in returned ${result.status}`))
    setPending(false)
    return false
  }

  return { start, pending }
}
