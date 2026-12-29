"use client"

import * as React from "react"
import { useMutation } from "convex/react"
import { api } from "@repo/backend/convex/_generated/api"
import { StarIcon } from "@hugeicons/core-free-icons"

import { Button } from "@/components/ui/button"
import { Icon } from "@/components/ui/icon"
import { toast } from "@/components/ui/toast"
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip"
import { track } from "@/lib/analytics"
import { errorMessage } from "@/lib/errors"
import { cn } from "@/lib/utils"

/**
 * Star or unstar a server. Shows the new state right away and goes back if saving fails. Favorites are listed
 * first on /me, /servers and in the server switcher.
 */
export function useFavorite(guildId: string, favorite: boolean) {
  const setFavorite = useMutation(api.member.setFavorite)
  const [pending, setPending] = React.useState<boolean | null>(null)
  const shown = pending ?? favorite

  const toggle = async () => {
    const next = !shown
    setPending(next)
    try {
      await setFavorite({ guildId, favorite: next })
      track("server_favorite_toggled", { on: next })
    } catch (error) {
      toast.add({ title: "Couldn't change favorites", description: errorMessage(error), type: "error" })
    } finally {
      setPending(null)
    }
  }
  return { favorite: shown, toggle }
}

/** The star, filled when it's a favorite. */
export function StarGlyph({
  on,
  className,
  ...props
}: { on: boolean } & Omit<React.ComponentProps<typeof Icon>, "icon">) {
  return <Icon icon={StarIcon} className={cn(on && "fill-current", className)} {...props} />
}

/** An icon button that stars or unstars a server, with a tooltip saying which. */
export function FavoriteButton({
  guildId,
  name,
  favorite,
  className,
}: {
  guildId: string
  name: string
  favorite: boolean
  className?: string
}) {
  const { favorite: on, toggle } = useFavorite(guildId, favorite)
  const label = on ? "Remove from favorites" : "Add to favorites"
  const accessibleName = on ? `Remove ${name} from favorites` : `Add ${name} to favorites`
  return (
    <Tooltip>
      <TooltipTrigger
        render={
          <Button
            variant="ghost"
            size="icon-sm"
            aria-label={accessibleName}
            aria-pressed={on}
            onClick={toggle}
            className={className}
          />
        }
      >
        <StarGlyph on={on} />
      </TooltipTrigger>
      <TooltipContent>{label}</TooltipContent>
    </Tooltip>
  )
}
