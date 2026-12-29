"use client"

import * as React from "react"
import Link from "next/link"
import { useRouter, useSearchParams } from "next/navigation"
import { useAction, useConvexAuth, useQuery } from "convex/react"
import { api } from "@repo/backend/convex/_generated/api"

import { SiteHeader } from "@/components/app/site-header"
import { Button } from "@/components/ui/button"
import { Empty, EmptyContent, EmptyDescription, EmptyHeader, EmptyMedia, EmptyTitle } from "@/components/ui/empty"
import { Spinner } from "@/components/ui/spinner"
import { track } from "@/lib/analytics"
import { errorMessage } from "@/lib/errors"

/**
 * Where Discord sends people back to, after adding Otto to a server
 * (`state=add`, with `guild_id`) or sharing their server list
 * (`state=servers:…`, with a `code` for the backend to read the list).
 */
export default function DiscordCallbackPage() {
  return (
    <div className="flex min-h-svh flex-col">
      <title>Back from Discord</title>
      <SiteHeader />
      <main className="flex flex-1 items-center justify-center px-4">
        <React.Suspense fallback={<Spinner />}>
          <Callback />
        </React.Suspense>
      </main>
    </div>
  )
}

function Callback() {
  const params = useSearchParams()
  const state = params.get("state") ?? ""
  const error = params.get("error")
  const guildId = params.get("guild_id")
  const code = params.get("code")

  if (state.startsWith("servers:")) {
    if (error || !code) {
      return (
        <Message
          title="Your servers weren't loaded"
          description="Discord didn't share your server list. You can try again, or add Otto from Discord."
        />
      )
    }
    return <ServerList code={code} state={state.slice("servers:".length)} />
  }
  if (error || !guildId) {
    return <Message title="Otto wasn't added" description="Nothing changed. You can try again." />
  }
  return <Joining guildId={guildId} code={code} />
}

/** Hand Discord's code to the backend, then go back to the picker. */
function ServerList({ code, state }: { code: string; state: string }) {
  const router = useRouter()
  const { isLoading, isAuthenticated } = useConvexAuth()
  const complete = useAction(api.serverList.complete)
  const [failure, setFailure] = React.useState<string | null>(null)
  const started = React.useRef(false)

  React.useEffect(() => {
    if (isLoading || !isAuthenticated || started.current) return
    // Codes work once, so don't send it twice (Strict Mode runs effects twice).
    started.current = true
    complete({ code, state })
      .then(() => router.replace("/servers#add-otto"))
      .catch((e) => setFailure(errorMessage(e)))
  }, [isLoading, isAuthenticated, complete, code, state, router])

  if (!isLoading && !isAuthenticated) {
    return <Message title="Sign in to load your servers" description="Sign in, then choose Load my servers again." />
  }
  if (failure) return <Message title="Couldn't load your servers" description={failure} />
  return <Waiting title="Loading your servers…" />
}

/** Otto was just added: wait until it has set the server up, then open its dashboard. */
function Joining({ guildId, code }: { guildId: string; code: string | null }) {
  const router = useRouter()
  const joined = useQuery(api.guilds.joined, { guildId })
  const completeInstall = useAction(api.serverList.completeInstall)
  const [slow, setSlow] = React.useState(false)
  const sent = React.useRef(false)

  // The install also shared their server list: save it, so the dashboard can
  // offer their other servers. Nice to have, so failures are only logged.
  React.useEffect(() => {
    if (!code || sent.current) return
    sent.current = true
    completeInstall({ code, redirectUri: `${window.location.origin}${window.location.pathname}` }).catch((e) =>
      console.warn("Couldn't save the server list", e)
    )
  }, [code, completeInstall])

  React.useEffect(() => {
    if (!joined) return
    track("otto_added")
    router.replace(`/g/${guildId}`)
  }, [joined, guildId, router])

  React.useEffect(() => {
    const timer = setTimeout(() => setSlow(true), 20_000)
    return () => clearTimeout(timer)
  }, [])

  if (slow && !joined) {
    return (
      <Message
        title="Still waiting for Otto"
        description="Otto was added, but it hasn't finished setting up. It may be offline. Keep this page open and your dashboard will open when it's ready."
      />
    )
  }
  return <Waiting title="Setting Otto up in your server…" />
}

function Waiting({ title }: { title: string }) {
  return (
    <Empty>
      <EmptyHeader>
        <EmptyMedia>
          <Spinner className="size-6" />
        </EmptyMedia>
        <EmptyTitle>{title}</EmptyTitle>
      </EmptyHeader>
    </Empty>
  )
}

function Message({ title, description }: { title: string; description: string }) {
  return (
    <Empty>
      <EmptyHeader>
        <EmptyTitle>{title}</EmptyTitle>
        <EmptyDescription>{description}</EmptyDescription>
      </EmptyHeader>
      <EmptyContent>
        <Button variant="outline" render={<Link href="/servers" />}>
          Back to your servers
        </Button>
      </EmptyContent>
    </Empty>
  )
}
