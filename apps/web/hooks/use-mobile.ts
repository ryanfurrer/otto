import { useMediaQuery } from "@/lib/use-media-query"

const MOBILE_BREAKPOINT = 768

/**
 * Whether the window is phone-sized (under 768px), kept up to date. False on
 * the server and while hydrating, then the real value, as before.
 */
export function useIsMobile() {
  return useMediaQuery(`(max-width: ${MOBILE_BREAKPOINT - 1}px)`)
}
