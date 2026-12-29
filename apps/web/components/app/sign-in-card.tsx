"use client"

import * as React from "react"
import { useOauth, useSignInWithDiscord } from "@convex-dev/auth/methods/discord/react"
import { api } from "@repo/backend/convex/_generated/api"
import { Icon } from "@/components/ui/icon"
import { DiscordIcon } from "@hugeicons/core-free-icons"

import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert"
import { Button } from "@/components/ui/button"
import { Card, CardContent, CardDescription, CardFooter, CardHeader, CardTitle } from "@/components/ui/card"
import { Spinner } from "@/components/ui/spinner"
import { track } from "@/lib/analytics"

function flowErrorMessage(error: NonNullable<ReturnType<typeof useOauth>["flowError"]>) {
  switch (error.error) {
    case "ACCESS_DENIED":
      return "Sign-in was cancelled."
    case "EXPIRED":
      return "That sign-in took too long. Please try again."
    case "INVALID_FLOW":
      return "This sign-in can't be completed here. Please try again."
    default:
      return "Something went wrong during sign-in. Please try again."
  }
}

export function SignInCard({ title = "Sign in", description }: { title?: string; description?: string }) {
  const { signIn } = useSignInWithDiscord(api.auth)
  const { flowError } = useOauth()
  const [pending, setPending] = React.useState(false)
  const [startError, setStartError] = React.useState<string | null>(null)

  const error = startError ?? (flowError ? flowErrorMessage(flowError) : null)

  return (
    <Card className="w-full max-w-sm">
      <CardHeader>
        <CardTitle>{title}</CardTitle>
        <CardDescription>
          {description ?? "Use your Discord account. You'll see the servers you can manage."}
        </CardDescription>
      </CardHeader>
      {error && (
        <CardContent>
          <Alert variant="destructive">
            <AlertTitle>Couldn&apos;t sign in</AlertTitle>
            <AlertDescription>{error}</AlertDescription>
          </Alert>
        </CardContent>
      )}
      <CardFooter>
        <Button
          className="w-full"
          disabled={pending}
          onClick={async () => {
            setStartError(null)
            setPending(true)
            track("sign_in_started", { from: "card" })
            const result = await signIn()
            if (result.status === "redirect") return
            console.error("Discord sign-in failed to start", result.userError)
            setStartError("Couldn't start Discord sign-in. Please try again.")
            setPending(false)
          }}
        >
          {pending ? <Spinner data-icon="inline-start" /> : <Icon icon={DiscordIcon} data-icon="inline-start" />}
          Continue with Discord
        </Button>
      </CardFooter>
    </Card>
  )
}
