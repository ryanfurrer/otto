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

/**
 * Permissions the bot asks for when invited: View Channels, Send Messages,
 * Embed Links, Read Message History, Mention Everyone (for alert pings), Add
 * Reactions (the 👍/👎 on AI replies), Manage Messages (to take back someone's
 * old rating when they pick the other one; without it both stay), and Create
 * Public Threads and Send Messages in Threads (for Ask Otto's setup threads).
 * Discord adds these to the Otto role when the server is added or re-authorized.
 */
const INVITE_PERMISSIONS = 1024 + 2048 + 16384 + 65536 + 131072 + 64 + 8192 + 2 ** 35 + 2 ** 38

/** Where Discord sends people back to after adding Otto or sharing their server list. */
export const DISCORD_CALLBACK_PATH = "/discord/callback"

/**
 * Discord's "add to server" link. `guildId` preselects a server and hides
 * Discord's server dropdown. `redirectUri` brings the person back to the
 * dashboard afterwards (it must be listed under OAuth2 > Redirects in the
 * Developer Portal) and also shares their server list with the dashboard.
 */
export function inviteUrl(options: { guildId?: string; redirectUri?: string } = {}) {
  const clientId = process.env.NEXT_PUBLIC_DISCORD_CLIENT_ID
  if (!clientId) return null
  const params = new URLSearchParams({
    client_id: clientId,
    scope: "bot applications.commands",
    permissions: String(INVITE_PERMISSIONS),
  })
  if (options.guildId) {
    params.set("guild_id", options.guildId)
    params.set("disable_guild_select", "true")
  }
  if (options.redirectUri) {
    // Also see their servers, so the dashboard's list of servers to add Otto to stays current.
    params.set("scope", "bot applications.commands identify guilds")
    params.set("redirect_uri", options.redirectUri)
    params.set("response_type", "code")
    params.set("state", "add")
  }
  return `https://discord.com/oauth2/authorize?${params}`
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
