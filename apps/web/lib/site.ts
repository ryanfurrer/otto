import { inviteLink } from "@repo/backend/convex/lib/permissions"

/** Branding and links. Rename the bot here. */
export const SITE = {
  name: "Otto",
  /** One line on what Otto is. Used for link previews and search results. */
  tagline: "A friendly Discord bot that celebrates your members and keeps your server in the loop.",
  /** Browser tab and link preview title for the home page. */
  title: "Otto, a friendly bot for your Discord community",
  /** Used for link previews (og:image etc.), which need absolute URLs. */
  url:
    process.env.NEXT_PUBLIC_SITE_URL ??
    (process.env.VERCEL_PROJECT_PRODUCTION_URL
      ? `https://${process.env.VERCEL_PROJECT_PRODUCTION_URL}`
      : "http://localhost:3000"),
  /** Otto's code. */
  github: "https://github.com/ryanfurrer/otto",
}

/**
 * Who made Otto, for "Made by" in the home page's footer. The link stays
 * hidden until `url` is set to the creator's personal site.
 */
export const CREATOR: { name: string; url: string } = {
  name: "Ryan Furrer",
  url: "https://www.ryanfurrer.com/",
}

/**
 * Logo and browser icons. `next dev` uses the Otto Test Bot artwork in public/dev/
 * so local tabs are easy to tell apart from production. Originals are in brand/ and brand/dev/.
 */
const BRAND_DIR = process.env.NODE_ENV === "development" ? "/dev" : ""

export const BRAND = {
  logo: `${BRAND_DIR}/otto-logo.png`,
  favicon: `${BRAND_DIR}/favicon.ico`,
  icon: `${BRAND_DIR}/icon.png`,
  appleIcon: `${BRAND_DIR}/apple-icon.png`,
}

/** Where Discord sends people back to after adding Otto or sharing their server list. */
export const DISCORD_CALLBACK_PATH = "/discord/callback"

/**
 * Discord's "add to server" link, built from the shared permission list
 * (`@repo/backend/convex/lib/permissions`) so it can't drift from the bot's.
 * `guildId` preselects a server and hides Discord's server dropdown.
 * `redirectUri` brings the person back to the dashboard afterwards (it must be
 * listed under OAuth2 > Redirects in the Developer Portal) and also shares
 * their server list with the dashboard.
 */
export function inviteUrl(options: { guildId?: string; redirectUri?: string } = {}) {
  const clientId = process.env.NEXT_PUBLIC_DISCORD_CLIENT_ID
  if (!clientId) return null
  return inviteLink({ clientId, ...options })
}

/** Discord's screen for sharing your server list with the dashboard. */
export function serverListUrl(state: string, redirectUri: string) {
  const clientId = process.env.NEXT_PUBLIC_DISCORD_CLIENT_ID
  if (!clientId) return null
  const params = new URLSearchParams({
    client_id: clientId,
    response_type: "code",
    scope: "identify guilds",
    redirect_uri: redirectUri,
    state: `servers:${state}`,
    // Skip the consent screen when they've already said yes once.
    prompt: "none",
  })
  return `https://discord.com/oauth2/authorize?${params}`
}
