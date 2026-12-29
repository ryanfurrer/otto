"use client"

import * as React from "react"
import { useOauth } from "@convex-dev/auth/methods/discord/react"
import { Icon } from "@/components/ui/icon"
import { DiscordIcon } from "@hugeicons/core-free-icons"

import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert"
import { Button } from "@/components/ui/button"
import { Card, CardContent, CardDescription, CardFooter, CardHeader, CardTitle } from "@/components/ui/card"
import { Spinner } from "@/components/ui/spinner"
import { SIGN_IN_FAILED, useDiscordSignIn } from "@/hooks/use-discord-sign-in"

function flowErrorMessage(error: NonNullable<ReturnType<typeof useOauth>["flowError"]>) {
  switch (error.error) {
    case "ACCESS_DENIED":
      return "Sign-in was cancelled."
    case "EXPIRED":
      return "That sign-in timed out. Try again."
    case "INVALID_FLOW":
      return "This browser didn't start that sign-in, or already finished it. Try again."
    default:
      return "Discord sign-in didn't finish. Try again."
  }
}

export function SignInCard({ title = "Sign in", description }: { title?: string; description?: string }) {
  const { start, pending } = useDiscordSignIn("card")
  const [failed, setFailed] = React.useState(false)
  const { flowError } = useOauth()

  const error = failed ? SIGN_IN_FAILED.description : flowError ? flowErrorMessage(flowError) : null

  return (
    <Card className="w-full max-w-sm">
      <CardHeader>
        <CardTitle>{title}</CardTitle>
        <CardDescription>{description ?? "Use your Discord account to see your servers."}</CardDescription>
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
            setFailed(false)
            setFailed(!(await start()))
          }}
        >
          {pending ? <Spinner data-icon="inline-start" /> : <Icon icon={DiscordIcon} data-icon="inline-start" />}
          Continue with Discord
        </Button>
      </CardFooter>
    </Card>
  )
}
