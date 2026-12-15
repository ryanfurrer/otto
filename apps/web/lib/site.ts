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
}

/**
 * Permissions the bot asks for when invited: View Channels, Send Messages,
 * Embed Links, Read Message History and Mention Everyone (for alert pings).
 */
const INVITE_PERMISSIONS = 1024 + 2048 + 16384 + 65536 + 131072

export function inviteUrl() {
  const clientId = process.env.NEXT_PUBLIC_DISCORD_CLIENT_ID
  if (!clientId) return null
  const params = new URLSearchParams({
    client_id: clientId,
    scope: "bot applications.commands",
    permissions: String(INVITE_PERMISSIONS),
  })
  return `https://discord.com/oauth2/authorize?${params}`
}
