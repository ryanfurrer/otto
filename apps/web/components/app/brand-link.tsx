import Image from "next/image"
import Link from "next/link"

import { BrandMenu } from "@/components/app/brand-menu"
import { BRAND, SITE } from "@/lib/site"

/**
 * Otto's logo and name, linking home. Used at the start of page headers.
 * `compact` shows just the logo on phones, to leave room for what follows.
 * Right-click it for the brand pages.
 */
export function BrandLink({ compact = false }: { compact?: boolean }) {
  return (
    <BrandMenu>
      <Link
        href="/"
        className="flex shrink-0 items-center gap-2 font-medium"
        aria-label={compact ? SITE.name : undefined}
      >
        <Image src={BRAND.logo} alt="" width={28} height={28} priority />
        <span className={compact ? "hidden sm:inline" : undefined}>{SITE.name}</span>
      </Link>
    </BrandMenu>
  )
}
