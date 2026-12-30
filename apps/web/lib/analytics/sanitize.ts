/**
 * Strips what could identify a person or a server from URLs before they leave
 * the browser. Pages are named by their route ("/g/[guildId]/trackers"), so
 * PostHog groups them the same way the code does and never sees a server id,
 * a tracker's name or a query string (like Discord's sign-in code).
 */

/** Route segments that hold an id or a name, as [param] like the app folder. */
const ROUTES: [RegExp, string][] = [
  [/^\/g\/[^/]+/, "/g/[guildId]"],
  [/^\/hub\/[^/]+/, "/hub/[guildId]"],
  [/\/trackers\/(?!new(?:\/|$))[^/]+/, "/trackers/[trackerKey]"],
]

/** A Discord id (snowflake) anywhere else in a path. */
const SNOWFLAKE = /\/\d{15,21}(?=\/|$)/g

/** A path with ids and names swapped for their route params, and no query or hash. */
export function sanitizePath(path: string): string {
  let clean = path.split(/[?#]/)[0] || "/"
  for (const [pattern, param] of ROUTES) clean = clean.replace(pattern, param)
  return clean.replace(SNOWFLAKE, "/[id]")
}

/**
 * A URL on this site keeps its origin and a sanitized path. Any other site
 * (a referrer) keeps only its origin. Anything that doesn't parse is dropped.
 */
export function sanitizeUrl(url: string, siteOrigin: string): string | null {
  let parsed: URL
  try {
    parsed = new URL(url)
  } catch {
    return null
  }
  if (parsed.origin !== siteOrigin) return parsed.origin
  return parsed.origin + sanitizePath(parsed.pathname)
}

/** Event properties that hold a URL or a path, including the "initial" copies PostHog keeps. */
const URL_KEYS = ["$current_url", "$referrer", "$initial_current_url", "$initial_referrer", "$prev_pageview_url"]
const PATH_KEYS = ["$pathname", "$initial_pathname", "$prev_pageview_pathname"]
/** Page titles carry the server's name, so they never go. */
const DROP_KEYS = ["title", "$title"]

type Props = Record<string, unknown>

function cleanProps(props: Props, siteOrigin: string) {
  for (const key of URL_KEYS) {
    if (typeof props[key] === "string") props[key] = sanitizeUrl(props[key], siteOrigin)
  }
  for (const key of PATH_KEYS) {
    if (typeof props[key] === "string") props[key] = sanitizePath(props[key])
  }
  for (const key of DROP_KEYS) delete props[key]
}

/** Cleans an event's properties, and the person properties PostHog sets with it, in place. */
export function sanitizeEventProperties(
  event: { properties?: Props; $set?: Props; $set_once?: Props },
  siteOrigin: string
) {
  for (const props of [event.properties, event.$set, event.$set_once]) {
    if (props) cleanProps(props, siteOrigin)
  }
  if (event.properties?.$set) cleanProps(event.properties.$set as Props, siteOrigin)
  if (event.properties?.$set_once) cleanProps(event.properties.$set_once as Props, siteOrigin)
}
