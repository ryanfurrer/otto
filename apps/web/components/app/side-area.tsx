"use client"

import Image from "next/image"
import Link from "next/link"
import { ArrowLeft01Icon } from "@hugeicons/core-free-icons"

import { Icon } from "@/components/ui/icon"
import { SidebarMenu, SidebarMenuButton, SidebarMenuItem } from "@/components/ui/sidebar"
import { useLastPlace } from "@/lib/last-place"
import { BRAND, SITE } from "@/lib/site"

/**
 * Areas off to the side of the two modes (Otto staff, Account) share these: the area's name at the top of
 * the sidebar, and a way back to where you came from at the bottom.
 */

/**
 * The top of the sidebar: Otto's logo and name, linking to the area's first page, with the area's name
 * after it as a plain label. It's one line of text so the label, which is smaller, sits on Otto's baseline;
 * the logo is lifted so its middle is on the middle of Otto's capitals.
 */
export function AreaBrand({ href, label }: { href: string; label: string }) {
  return (
    <div className="flex h-12 items-center px-2">
      <p className="text-sm leading-none">
        <Link href={href} aria-label={`${SITE.name} ${label.toLowerCase()} home`} className="font-medium">
          <Image
            src={BRAND.logo}
            alt=""
            width={28}
            height={28}
            className="me-2.5 inline-block [vertical-align:calc(0.5cap-14px)]"
          />
          {SITE.name}
        </Link>
        <span className="ms-2 text-xs text-muted-foreground">{label}</span>
      </p>
    </div>
  )
}

/**
 * The way out, at the bottom of the sidebar: wherever you came from, or your servers. `place` is this
 * area's own remembered name, so it isn't offered as the way back.
 */
export function BackToLastPlace({ place }: { place: string }) {
  const last = useLastPlace(place)
  return (
    <SidebarMenu>
      <SidebarMenuItem>
        <SidebarMenuButton className="text-muted-foreground" render={<Link href={last?.href ?? "/servers"} />}>
          <Icon icon={ArrowLeft01Icon} />
          <span className="truncate">{last ? `Back to ${last.label}` : "Your servers"}</span>
        </SidebarMenuButton>
      </SidebarMenuItem>
    </SidebarMenu>
  )
}
