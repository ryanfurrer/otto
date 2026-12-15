import Image from "next/image"
import Link from "next/link"

import { BRAND, SITE } from "@/lib/site"

/** Otto's logo and name, linking home. Used at the start of page headers. */
export function BrandLink() {
  return (
    <Link href="/" className="flex items-center gap-2 font-medium">
      <Image src={BRAND.logo} alt="" width={28} height={28} priority />
      {SITE.name}
    </Link>
  )
}
