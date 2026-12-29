"use client"

import * as React from "react"
import Link from "next/link"
import { useAction, useConvexAuth, useMutation, useQuery } from "convex/react"
import { api } from "@repo/backend/convex/_generated/api"
import type { ManagedGuild } from "@repo/backend/convex/access"
import { Icon } from "@/components/ui/icon"
import {
  ArrowRight01Icon,
  ArrowUpRight01Icon,
  Link04Icon,
  ServerStack01Icon,
  Settings02Icon,
  Tick02Icon,
} from "@hugeicons/core-free-icons"

import { AddOttoButton } from "@/components/app/add-otto"
import { CommandPalette, SearchButton } from "@/components/app/command-palette"
import { BackLink } from "@/components/app/links"
import { StarGlyph, useFavorite } from "@/components/app/favorite"
import { useCopyHubLink } from "@/components/app/copy-leaderboard-link"
import { GuildAvatar } from "@/components/app/guild-avatar"
import { SignInCard } from "@/components/app/sign-in-card"
import { SiteHeader } from "@/components/app/site-header"
import { useMode } from "@/components/app/mode"
import { UserMenu } from "@/components/app/user-menu"
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Card, CardContent, CardDescription, CardFooter, CardHeader, CardTitle } from "@/components/ui/card"
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu"
import { Empty, EmptyDescription, EmptyHeader, EmptyMedia, EmptyTitle } from "@/components/ui/empty"
import { Input } from "@/components/ui/input"
import { Sheet, SheetContent, SheetTitle, SheetTrigger } from "@/components/ui/sheet"
import { Skeleton } from "@/components/ui/skeleton"
import { Spinner } from "@/components/ui/spinner"
import { useIsMobile } from "@/hooks/use-mobile"
import { track } from "@/lib/analytics"
import { errorMessage } from "@/lib/errors"
import { useLastPlace } from "@/lib/last-place"
import { DISCORD_CALLBACK_PATH, serverListUrl } from "@/lib/site"

export default function ServersPage() {
  const { isLoading, isAuthenticated } = useConvexAuth()
  // "For server admins": this is where admin mode starts.
  useMode("manage")

  return (
    <div className="flex min-h-svh flex-col">
      <title>Your servers</title>
      <SiteHeader>
        {isAuthenticated && (
          <CommandPalette mode="manage" groups={[]}>
            <SearchButton variant="icon" />
            <UserMenu />
          </CommandPalette>
        )}
      </SiteHeader>
      <main className="flex flex-1 flex-col items-center px-4 py-10 sm:px-6">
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
  const [search, setSearch] = React.useState("")
  const lastPlace = useLastPlace()
  const favorites = useQuery(api.member.favorites)

  React.useEffect(() => {
    myGuilds({})
      .then(setGuilds)
      .catch((e) => setError(errorMessage(e)))
  }, [myGuilds])

  // Favorites first, then the rest, each by name.
  const starred = new Set(favorites ?? [])
  const shown = (guilds ?? [])
    .filter((g) => g.name.toLowerCase().includes(search.trim().toLowerCase()))
    .sort((a, b) => Number(starred.has(b.guildId)) - Number(starred.has(a.guildId)) || a.name.localeCompare(b.name))

  return (
    // Your servers as a launcher, with adding Otto in a panel beside it (under it on smaller screens).
    <div className="grid w-full max-w-6xl items-start gap-10 lg:grid-cols-[minmax(0,1fr)_20rem] lg:gap-8">
      <section className="flex min-w-0 flex-col gap-6">
        {/* Back to wherever you came from in this tab, if anywhere (a server's dashboard, a Server Hub, …). */}
        {lastPlace && <BackLink href={lastPlace.href}>Back to {lastPlace.label}</BackLink>}
        <div className="flex flex-wrap items-end justify-between gap-4">
          <div className="flex flex-col gap-3.5">
            <h1 className="trim-y text-xl font-medium">Your servers</h1>
            <p className="trim-y text-sm text-muted-foreground">Pick a server to manage it or open its Server Hub.</p>
          </div>
          {guilds && guilds.length > 12 && (
            <Input
              type="search"
              placeholder="Search your servers"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              aria-label="Search your servers"
              className="sm:w-60"
            />
          )}
        </div>

        {error && (
          <Alert variant="destructive">
            <AlertTitle>Couldn&apos;t load your servers</AlertTitle>
            <AlertDescription>{error}</AlertDescription>
          </Alert>
        )}

        {!guilds && !error && (
          <div className={TILE_GRID}>
            {[0, 1, 2].map((i) => (
              <Skeleton key={i} className="h-37 sm:h-41" />
            ))}
          </div>
        )}

        {guilds?.length === 0 && (
          <Empty className="border">
            <EmptyHeader>
              <EmptyMedia variant="icon">
                <Icon icon={ServerStack01Icon} />
              </EmptyMedia>
              <EmptyTitle>No servers with Otto yet</EmptyTitle>
              <EmptyDescription>
                Add Otto to a server you manage, or ask a server&apos;s admins to add it.
              </EmptyDescription>
            </EmptyHeader>
          </Empty>
        )}

        {guilds &&
          guilds.length > 0 &&
          (shown.length === 0 ? (
            <p className="trim-y text-sm text-muted-foreground">No servers match “{search}”.</p>
          ) : (
            <ul className={TILE_GRID}>
              {shown.map((guild) => (
                <li key={guild.guildId} className="flex">
                  <ServerTile guild={guild} favorite={starred.has(guild.guildId)} />
                </li>
              ))}
            </ul>
          ))}
      </section>

      <AddOttoPanel />
    </div>
  )
}

/** Three across on a phone, more as the column gets wider. */
const TILE_GRID =
  "grid grid-cols-[repeat(auto-fill,minmax(6.5rem,1fr))] gap-2 sm:grid-cols-[repeat(auto-fill,minmax(9rem,1fr))] sm:gap-3"

/**
 * A server's tile: its icon, name and your role there. It has no buttons of its own; picking it opens what you
 * can do there, as a menu, or a sheet from the bottom on a phone.
 */
function ServerTile({ guild, favorite }: { guild: ManagedGuild; favorite: boolean }) {
  const isMobile = useIsMobile()
  const star = useFavorite(guild.guildId, favorite)
  const starLabel = star.favorite ? "Remove from favorites" : "Add to favorites"
  const [open, setOpen] = React.useState(false)
  const { copied, copy } = useCopyHubLink(guild.guildId, guild.name)
  const actions = serverActions(guild)

  const tile = (
    <button
      type="button"
      className="relative flex w-full min-w-0 flex-col items-center gap-3.5 rounded-2xl border bg-card px-2 pt-5 pb-4 text-center transition-colors outline-none hover:bg-muted/50 focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50 data-popup-open:border-ring sm:px-3"
    >
      {star.favorite && (
        <span className="absolute end-2.5 top-2.5">
          <StarGlyph on className="size-3.5" />
          <span className="sr-only">Favorite</span>
        </span>
      )}
      <GuildAvatar name={guild.name} iconUrl={guild.iconUrl} className="size-13 text-base sm:size-16 sm:text-lg" />
      {/* The badge sits at the bottom, so badges line up across a row when a name takes two lines. */}
      <span className="flex w-full min-w-0 flex-1 flex-col items-center gap-3">
        <span className="line-clamp-2 w-full trim-y text-sm font-medium text-balance break-words">{guild.name}</span>
        <Badge variant={guild.canManage ? "secondary" : "outline"} className="mt-auto">
          {guild.canManage ? "Manager" : "Member"}
        </Badge>
      </span>
    </button>
  )

  if (isMobile) {
    return (
      <Sheet open={open} onOpenChange={setOpen}>
        <SheetTrigger render={tile} />
        <SheetContent
          side="bottom"
          showCloseButton={false}
          className="gap-5 p-4 pb-[calc(1rem+env(safe-area-inset-bottom))]"
        >
          <div className="flex min-w-0 items-center gap-3">
            <GuildAvatar name={guild.name} iconUrl={guild.iconUrl} className="size-10" />
            <div className="flex min-w-0 flex-1 flex-col items-start gap-3">
              <SheetTitle className="w-full trim-y truncate">{guild.name}</SheetTitle>
              <Badge variant={guild.canManage ? "secondary" : "outline"}>
                {guild.canManage ? "Manager" : "Member"}
              </Badge>
            </div>
          </div>
          <div className="flex flex-col gap-2">
            {actions.manage && (
              <Button size="lg" render={<Link href={`/g/${guild.guildId}`} />}>
                Manage
                <Icon icon={ArrowRight01Icon} data-icon="inline-end" />
              </Button>
            )}
            {actions.hub && (
              <Button size="lg" variant="outline" render={<Link href={`/hub/${guild.guildId}`} />}>
                Open Server Hub
                <Icon icon={ArrowUpRight01Icon} data-icon="inline-end" />
              </Button>
            )}
            {actions.share ? (
              <Button size="lg" variant="outline" onClick={copy}>
                {copied ? "Copied" : "Copy Server Hub link"}
                <Icon icon={copied ? Tick02Icon : Link04Icon} data-icon="inline-end" />
              </Button>
            ) : (
              <p className="trim-y text-sm text-muted-foreground">{actions.hiddenHint}</p>
            )}
            <Button size="lg" variant="outline" aria-pressed={star.favorite} onClick={star.toggle}>
              {starLabel}
              <StarGlyph on={star.favorite} data-icon="inline-end" />
            </Button>
          </div>
        </SheetContent>
      </Sheet>
    )
  }

  return (
    <DropdownMenu open={open} onOpenChange={setOpen}>
      <DropdownMenuTrigger render={tile} />
      <DropdownMenuContent className="w-auto min-w-(--anchor-width)">
        {actions.manage && (
          <DropdownMenuItem render={<Link href={`/g/${guild.guildId}`} />}>
            <Icon icon={Settings02Icon} />
            Manage
          </DropdownMenuItem>
        )}
        {actions.hub && (
          <DropdownMenuItem render={<Link href={`/hub/${guild.guildId}`} />}>
            <Icon icon={ArrowUpRight01Icon} />
            Open Server Hub
          </DropdownMenuItem>
        )}
        {(actions.manage || actions.hub) && <DropdownMenuSeparator />}
        {actions.share ? (
          <DropdownMenuItem onClick={copy}>
            <Icon icon={Link04Icon} />
            Copy Server Hub link
          </DropdownMenuItem>
        ) : (
          <p className="max-w-56 trim-y px-2 py-2 text-sm text-muted-foreground">{actions.hiddenHint}</p>
        )}
        <DropdownMenuItem onClick={star.toggle}>
          <StarGlyph on={star.favorite} />
          {starLabel}
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  )
}

/** What you can do with a server from here, going by your role and who can see its Server Hub. */
function serverActions(guild: ManagedGuild) {
  const managersOnly = guild.leaderboardVisibility === "managers"
  return {
    manage: guild.canManage,
    // Managers can always open it. Members can when it's not managers only.
    hub: guild.canManage || !managersOnly,
    share: !managersOnly,
    hiddenHint: guild.canManage
      ? "Only bot managers can see its Server Hub. Change who can see it in Settings to share it."
      : "Only bot managers can see its Server Hub.",
  }
}

/**
 * Servers you manage that Otto isn't in yet, each a one-click add. The list comes from Discord whenever you add
 * Otto, or from "Load my servers" if you haven't added it from here yet. Beside the launcher on wide screens
 * (sticky, scrolling on its own), under it otherwise.
 */
function AddOttoPanel() {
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
      track("server_list_shared")
      const url = serverListUrl(state, redirectUri)
      if (url) window.location.href = url
    } catch {
      setPending(false)
    }
  }

  const shown = addable?.guilds.filter((g) => g.name.toLowerCase().includes(search.trim().toLowerCase())) ?? []

  return (
    <Card id="add-otto" size="sm" className="scroll-mt-20 lg:sticky lg:top-6 lg:max-h-[calc(100svh-3rem)]">
      <CardHeader>
        <CardTitle>Add Otto</CardTitle>
        <CardDescription>
          {addable === null
            ? "Discord asks you to share your server list with Otto. Then you can add Otto to any server you manage."
            : "Servers you manage that don't have Otto yet. Confirm on Discord and you'll land on its dashboard."}
        </CardDescription>
      </CardHeader>

      {addable === undefined ? (
        <CardContent>
          <Skeleton className="h-28" />
        </CardContent>
      ) : addable === null ? (
        <CardContent>
          <Button className="w-full" onClick={shareList} disabled={pending}>
            {pending && <Spinner data-icon="inline-start" />}
            Load my servers
          </Button>
        </CardContent>
      ) : (
        <CardContent className="flex min-h-0 flex-col gap-4">
          {addable.guilds.length > 6 && (
            <Input
              type="search"
              placeholder="Search"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              aria-label="Search the servers you can add Otto to"
            />
          )}
          {addable.guilds.length === 0 ? (
            <p className="trim-y text-sm text-muted-foreground">Otto is already in every server you manage.</p>
          ) : shown.length === 0 ? (
            <p className="trim-y text-sm text-muted-foreground">No servers match “{search}”.</p>
          ) : (
            <ul className="flex min-h-0 flex-col gap-3 overflow-y-auto pe-2">
              {shown.map((guild) => (
                <li key={guild.id} className="flex min-w-0 items-center gap-3">
                  <GuildAvatar name={guild.name} iconUrl={guild.iconUrl} className="size-7" />
                  <span className="trim-y min-w-0 flex-1 truncate text-sm font-medium">{guild.name}</span>
                  <AddOttoButton guildId={guild.id} variant="outline" size="sm" icon={false}>
                    Add
                  </AddOttoButton>
                </li>
              ))}
            </ul>
          )}
        </CardContent>
      )}

      <CardFooter>
        <p className="trim-y text-sm text-muted-foreground">
          {addable ? (
            <>
              Missing one?{" "}
              <Button variant="link" className="h-auto p-0" onClick={shareList} disabled={pending}>
                Refresh the list
              </Button>{" "}
              or pick it{" "}
            </>
          ) : (
            "Or pick a server "
          )}
          <AddOttoButton variant="link" className="h-auto p-0" icon={false}>
            on Discord
          </AddOttoButton>
          .
        </p>
      </CardFooter>
    </Card>
  )
}
