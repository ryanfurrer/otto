"use client"

import * as React from "react"
import { useMutation, useQuery } from "convex/react"
import { api } from "@repo/backend/convex/_generated/api"

import { Alert, AlertDescription } from "@/components/ui/alert"
import { Button } from "@/components/ui/button"
import { Card, CardContent, CardDescription, CardFooter, CardHeader, CardTitle } from "@/components/ui/card"
import { Field, FieldDescription, FieldGroup, FieldLabel, FieldSeparator } from "@/components/ui/field"
import { Input } from "@/components/ui/input"
import { Spinner } from "@/components/ui/spinner"
import { toast } from "@/components/ui/toast"
import { track } from "@/lib/analytics"
import { errorMessage } from "@/lib/errors"

/**
 * Set the staff email and password: the first visit (staff also give their
 * setup code), or later to change them (`change`).
 */
export function StaffSetUpCard({
  needsCode,
  change,
  email: currentEmail,
}: {
  needsCode: boolean
  change?: boolean
  email?: string | null
}) {
  const me = useQuery(api.users.me)
  const setUp = useMutation(api.staff.setUp)
  const [email, setEmail] = React.useState(currentEmail ?? "")
  const [code, setCode] = React.useState("")
  const [password, setPassword] = React.useState("")
  const [pending, setPending] = React.useState(false)
  const [error, setError] = React.useState<string | null>(null)

  return (
    <Card variant={change ? "plain" : "default"} className={change ? undefined : "w-full max-w-sm"}>
      <CardHeader>
        <CardTitle>{change ? "Your sign-in" : "Set up your staff sign-in"}</CardTitle>
        <CardDescription>
          {change
            ? "You can sign in with Discord or this email and password. Saving sets the email and a new password together."
            : needsCode
              ? "Use the email you were added with and the setup code you were given. After this, you can sign in with Discord or this email and password."
              : "You're Otto's owner, so there's no setup code. After this, you can sign in with Discord or this email and password."}
        </CardDescription>
      </CardHeader>
      <form
        onSubmit={async (event) => {
          event.preventDefault()
          setError(null)
          setPending(true)
          try {
            const result = await setUp({ email, password, code: needsCode ? code : undefined })
            if (!result.ok) setError(result.message)
            else track("staff_sign_in_saved", { change: !!change })
            if (result.ok && change) {
              setPassword("")
              toast.add({ title: "Sign-in saved", type: "success" })
            }
          } catch (e) {
            setError(errorMessage(e))
          } finally {
            setPending(false)
          }
        }}
      >
        <CardContent>
          <FieldGroup>
            {!change && me && (
              <>
                <FieldDescription>Signed in with Discord as {me.name}</FieldDescription>
                <FieldSeparator />
              </>
            )}
            <Field>
              <FieldLabel htmlFor="setup-email">Email</FieldLabel>
              <Input
                id="setup-email"
                name="username"
                type="email"
                autoComplete="username"
                required
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                disabled={pending}
              />
            </Field>
            {needsCode && (
              <Field>
                <FieldLabel htmlFor="setup-code">Setup code</FieldLabel>
                <Input
                  id="setup-code"
                  autoComplete="one-time-code"
                  placeholder="XXXX-XXXX"
                  required
                  value={code}
                  onChange={(e) => setCode(e.target.value)}
                  disabled={pending}
                />
              </Field>
            )}
            <Field>
              <FieldLabel htmlFor="setup-password">New password</FieldLabel>
              <Input
                id="setup-password"
                name="password"
                type="password"
                autoComplete="new-password"
                minLength={10}
                required
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                disabled={pending}
              />
              <FieldDescription>At least 10 characters.</FieldDescription>
            </Field>
            {error && (
              <Alert variant="destructive">
                <AlertDescription>{error}</AlertDescription>
              </Alert>
            )}
          </FieldGroup>
        </CardContent>
        <CardFooter className="mt-6">
          <Button type="submit" className={change ? "w-fit" : "w-full"} disabled={pending}>
            {pending && <Spinner data-icon="inline-start" />}
            {change ? "Save" : "Set password"}
          </Button>
        </CardFooter>
      </form>
    </Card>
  )
}
