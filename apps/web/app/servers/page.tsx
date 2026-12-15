"use client"

import * as React from "react"
import Link from "next/link"
import { useAction, useConvexAuth, useMutation, useQuery } from "convex/react"
import { api } from "@repo/backend/convex/_generated/api"
import type { ManagedGuild } from "@repo/backend/convex/access"
import { Icon } from "@/components/ui/icon"
import { ArrowRight01Icon, Link04Icon, ServerStack01Icon, Tick02Icon } from "@hugeicons/core-free-icons"

import { AddOttoButton } from "@/components/app/add-otto"
import { GuildAvatar } from "@/components/app/guild-avatar"
import { SignInCard } from "@/components/app/sign-in-card"
import { BrandLink } from "@/components/app/brand-link"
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
import { Input } from "@/components/ui/input"
import { Skeleton } from "@/components/ui/skeleton"
import { Spinner } from "@/components/ui/spinner"
import { toast } from "@/components/ui/toast"
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip"
import { errorMessage } from "@/lib/errors"
import { DISCORD_CALLBACK_PATH, serverListUrl } from "@/lib/site"

export default function ServersPage() {
  const { isLoading, isAuthenticated } = useConvexAuth()

  return (
    <div className="flex min-h-svh flex-col">
      <title>Your servers</title>
      <header className="flex h-14 items-center justify-between border-b px-4">
        <BrandLink />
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
          Servers you share with Otto. Manage the ones where you&apos;re a bot manager.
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
              <Icon icon={ServerStack01Icon} />
            </EmptyMedia>
            <EmptyTitle>No shared servers</EmptyTitle>
            <EmptyDescription>Add Otto to a server you manage below.</EmptyDescription>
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
                <CopyLeaderboardLink guild={guild} />
                {guild.canManage ? (
                  <Button variant="outline" render={<Link href={`/g/${guild.guildId}`} />}>
                    Manage
                    <Icon icon={ArrowRight01Icon} data-icon="inline-end" />
                  </Button>
                ) : (
                  guild.publicLeaderboard && (
                    <Button variant="outline" render={<Link href={`/leaderboard/${guild.guildId}`} />}>
                      Leaderboard
                      <Icon icon={ArrowRight01Icon} data-icon="inline-end" />
                    </Button>
                  )
                )}
              </ItemActions>
            </Item>
          ))}
        </ItemGroup>
      )}

      <AddOttoSection />
    </div>
  )
}

/**
 * Copies the server's public leaderboard link. Disabled, with a pointer to
 * Settings, while the leaderboard is private.
 */
function CopyLeaderboardLink({ guild }: { guild: ManagedGuild }) {
  const [copied, setCopied] = React.useState(false)
  const reset = React.useRef<ReturnType<typeof setTimeout>>(undefined)
  React.useEffect(() => () => clearTimeout(reset.current), [])

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(`${window.location.origin}/leaderboard/${guild.guildId}`)
      toast.add({ title: "Copied the leaderboard link", description: guild.name, type: "success" })
      // Show a checkmark in place for a moment.
      setCopied(true)
      clearTimeout(reset.current)
      reset.current = setTimeout(() => setCopied(false), 2000)
    } catch {
      toast.add({ title: "Couldn't copy the link", type: "error" })
    }
  }
  const hint = guild.publicLeaderboard
    ? copied
      ? "Copied"
      : "Copy the public leaderboard link"
    : guild.canManage
      ? "The leaderboard is private. Turn on Public leaderboard in Settings to share it."
      : "The leaderboard is private. A bot manager can make it public."

  return (
    <Tooltip>
      {/* A disabled button doesn't get hover events, so the wrapper carries the tooltip. */}
      <TooltipTrigger render={<span tabIndex={guild.publicLeaderboard ? -1 : 0} className="inline-flex" />}>
        <Button
          variant="ghost"
          size="icon"
          aria-label={hint}
          disabled={!guild.publicLeaderboard}
          onClick={copy}
        >
          <Icon icon={copied ? Tick02Icon : Link04Icon} />
        </Button>
      </TooltipTrigger>
      <TooltipContent className="max-w-64">{hint}</TooltipContent>
    </Tooltip>
  )
}

/**
 * Servers you manage that Otto isn't in yet, each a one-click add. The list
 * comes from Discord whenever you add Otto, or from "Load my servers" if you
 * haven't added it from here yet.
 */
function AddOttoSection() {
  const addable = useQuery(api.serverList.addable)
  const begin = useMutation(api.serverList.begin)
  const [search, setSearch] = React.useState("")
  const [pending, setPending] = React.useState(false)

  const shareList = async () => {
    setPending(true)
    try {
      const state = crypto.randomUUID().replaceAll("-", "")
      const redirectUri = `${window.location.origin}${DISCORD_CALLBACK_PATH}`
      await begin({ state, redirectUri })
      const url = serverListUrl(state, redirectUri)
      if (url) window.location.href = url
    } catch {
      setPending(false)
    }
  }

  const shown = addable?.guilds.filter((g) => g.name.toLowerCase().includes(search.trim().toLowerCase())) ?? []

  return (
    <section id="add-otto" className="flex scroll-mt-20 flex-col gap-3">
      <div className="flex flex-col gap-1">
        <h2 className="font-medium">Add Otto to a server</h2>
        <p className="text-sm text-muted-foreground">
          Pick a server here, confirm on Discord, and you&apos;ll land on its dashboard.
        </p>
      </div>

      {addable === undefined ? (
        <Skeleton className="h-16" />
      ) : addable === null ? (
        <Item variant="outline">
          <ItemMedia variant="icon">
            <Icon icon={ServerStack01Icon} />
          </ItemMedia>
          <ItemContent>
            <ItemTitle>Add Otto to more of your servers</ItemTitle>
            <ItemDescription>
              See every server you manage right here, then add Otto to any of them in one click.
            </ItemDescription>
          </ItemContent>
          <ItemActions>
            <Button onClick={shareList} disabled={pending}>
              {pending && <Spinner data-icon="inline-start" />}
              Load my servers
            </Button>
          </ItemActions>
        </Item>
      ) : (
        <>
          {addable.guilds.length > 6 && (
            <Input
              type="search"
              placeholder="Search your servers"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              aria-label="Search your servers"
            />
          )}
          {addable.guilds.length === 0 ? (
            <p className="text-sm text-muted-foreground">Otto is already in every server you manage.</p>
          ) : shown.length === 0 ? (
            <p className="text-sm text-muted-foreground">No servers match &quot;{search}&quot;.</p>
          ) : (
            <ItemGroup>
              {shown.map((guild) => (
                <Item key={guild.id} variant="outline" size="sm">
                  <ItemMedia>
                    <GuildAvatar name={guild.name} iconUrl={guild.iconUrl} className="size-8" />
                  </ItemMedia>
                  <ItemContent>
                    <ItemTitle>{guild.name}</ItemTitle>
                  </ItemContent>
                  <ItemActions>
                    <AddOttoButton guildId={guild.id} variant="outline" size="sm">
                      Add Otto
                    </AddOttoButton>
                  </ItemActions>
                </Item>
              ))}
            </ItemGroup>
          )}
        </>
      )}

      <p className="text-sm text-muted-foreground">
        {addable ? (
          <>
            Missing a server?{" "}
            <Button variant="link" className="h-auto p-0" onClick={shareList} disabled={pending}>
              Refresh the list
            </Button>{" "}
            or pick one{" "}
          </>
        ) : (
          "Or pick a server "
        )}
        <AddOttoButton variant="link" className="h-auto p-0" icon={false}>
          on Discord
        </AddOttoButton>
        .
      </p>
    </section>
  )
}
