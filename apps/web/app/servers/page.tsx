"use client"

import * as React from "react"
import Link from "next/link"
import { useAction, useConvexAuth } from "convex/react"
import { api } from "@repo/backend/convex/_generated/api"
import type { ManagedGuild } from "@repo/backend/convex/access"
import { HugeiconsIcon } from "@hugeicons/react"
import { ArrowRight01Icon, ChampionIcon, ServerStack01Icon } from "@hugeicons/core-free-icons"

import { GuildAvatar } from "@/components/app/guild-avatar"
import { SignInCard } from "@/components/app/sign-in-card"
import { UserMenu } from "@/components/app/user-menu"
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import {
  Empty,
  EmptyDescription,
  EmptyHeader,
  EmptyMedia,
  EmptyTitle,
} from "@/components/ui/empty"
import {
  Item,
  ItemActions,
  ItemContent,
  ItemDescription,
  ItemGroup,
  ItemMedia,
  ItemTitle,
} from "@/components/ui/item"
import { Skeleton } from "@/components/ui/skeleton"
import { Spinner } from "@/components/ui/spinner"
import { errorMessage } from "@/lib/errors"
import { SITE } from "@/lib/site"

export default function ServersPage() {
  const { isLoading, isAuthenticated } = useConvexAuth()

  return (
    <div className="flex min-h-svh flex-col">
      <title>Your servers</title>
      <header className="flex h-14 items-center justify-between border-b px-4">
        <Link href="/" className="font-medium">{SITE.name}</Link>
        {isAuthenticated && <UserMenu />}
      </header>
      <main className="flex flex-1 flex-col items-center px-4 py-10">
        {isLoading ? (
          <Spinner />
        ) : isAuthenticated ? (
          <ServerList />
        ) : (
          <div className="flex flex-1 items-center">
            <SignInCard />
          </div>
        )}
      </main>
    </div>
  )
}

function ServerList() {
  const myGuilds = useAction(api.access.myGuilds)
  const [guilds, setGuilds] = React.useState<ManagedGuild[] | null>(null)
  const [error, setError] = React.useState<string | null>(null)

  React.useEffect(() => {
    myGuilds({})
      .then(setGuilds)
      .catch((e) => setError(errorMessage(e)))
  }, [myGuilds])

  return (
    <div className="flex w-full max-w-xl flex-col gap-6">
      <div className="flex flex-col gap-1">
        <h1 className="text-xl font-medium">Your servers</h1>
        <p className="text-sm text-muted-foreground">
          Servers you share with the bot. Manage the ones where you&apos;re a bot manager.
        </p>
      </div>

      {error && (
        <Alert variant="destructive">
          <AlertTitle>Couldn&apos;t load your servers</AlertTitle>
          <AlertDescription>{error}</AlertDescription>
        </Alert>
      )}

      {!guilds && !error && (
        <div className="flex flex-col gap-3">
          <Skeleton className="h-16" />
          <Skeleton className="h-16" />
        </div>
      )}

      {guilds?.length === 0 && (
        <Empty className="border">
          <EmptyHeader>
            <EmptyMedia variant="icon">
              <HugeiconsIcon icon={ServerStack01Icon} />
            </EmptyMedia>
            <EmptyTitle>No shared servers</EmptyTitle>
            <EmptyDescription>
              Invite the bot to a server you manage, then come back here.
            </EmptyDescription>
          </EmptyHeader>
        </Empty>
      )}

      {guilds && guilds.length > 0 && (
        <ItemGroup>
          {guilds.map((guild) => (
            <Item key={guild.guildId} variant="outline">
              <ItemMedia>
                <GuildAvatar name={guild.name} iconUrl={guild.iconUrl} className="size-10" />
              </ItemMedia>
              <ItemContent>
                <ItemTitle>
                  {guild.name}
                  {guild.canManage && <Badge variant="secondary">Manager</Badge>}
                </ItemTitle>
                <ItemDescription>
                  {guild.canManage
                    ? "Configure trackers, alerts and settings."
                    : guild.publicLeaderboard
                      ? "View the leaderboard."
                      : "You don't have bot manager access here."}
                </ItemDescription>
              </ItemContent>
              <ItemActions>
                {guild.publicLeaderboard && (
                  <Button
                    variant="ghost"
                    size="icon"
                    aria-label="Public leaderboard"
                    render={<Link href={`/leaderboard/${guild.guildId}`} />}
                  >
                    <HugeiconsIcon icon={ChampionIcon} />
                  </Button>
                )}
                {guild.canManage && (
                  <Button variant="outline" render={<Link href={`/g/${guild.guildId}`} />}>
                    Manage
                    <HugeiconsIcon icon={ArrowRight01Icon} data-icon="inline-end" />
                  </Button>
                )}
              </ItemActions>
            </Item>
          ))}
        </ItemGroup>
      )}
    </div>
  )
}
