/** Branding and links. Rename the bot here. */
export const SITE = {
  name: "Otto",
  tagline: "Kudos, (joke) bans and live alerts for your Discord server.",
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
