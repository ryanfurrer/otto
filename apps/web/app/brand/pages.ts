/** The brand area's top tabs, in order. */
export const BRAND_PAGES = [
  { href: "/brand", label: "Brand guide" },
  { href: "/brand/assets", label: "Assets" },
  { href: "/brand/design-system", label: "Design system" },
] as const

/**
 * The tab a brand page belongs to. A page under a tab (like /brand/design-system/list-rows) keeps that tab
 * picked. The longest match wins, so /brand only takes pages no other tab claims.
 */
export function brandTabFor(pathname: string): string {
  return (
    BRAND_PAGES.findLast((page) => pathname === page.href || pathname.startsWith(`${page.href}/`))?.href ??
    BRAND_PAGES[0].href
  )
}
