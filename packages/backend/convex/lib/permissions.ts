/**
 * Every permission Otto asks for when it's added to a server, in one list.
 *
 * Add a permission here when a feature needs a new one, and nothing else: the
 * invite link (dashboard, README, the bot's own links), the "Update permissions"
 * button on Otto's replies and the dashboard's "Otto needs more permissions"
 * banner all read this list.
 *
 * Each entry says what it's for (`feature`, shown to managers) and when a server
 * needs it (`relevant`), so a server that never uses a feature isn't nagged
 * about its permission. The rules are checked by `guilds.permissionNotices`
 * from data the backend already has.
 *
 * Plain functions only (no Convex imports), so the web app and the bot can use
 * it too.
 */

/**
 * When a server needs a permission:
 * - `always`: Otto can't do its basic job without it.
 * - `alerts`: the server has a live alert (alerts ping roles and @everyone).
 * - `ratings`: the server has replies rated with reactions (made before the
 *   buttons), which Otto reads and tidies up with these two.
 * - `askOtto`: the server has had an Ask Otto conversation, or has AI answers
 *   on. The Ask Otto page shows these regardless.
 */
export type PermissionRule = "always" | "alerts" | "ratings" | "askOtto";

export type OttoPermission = {
  key: string;
  bit: bigint;
  /** What Discord calls it. */
  label: string;
  /** What Otto uses it for, in a few words after "for": "Ask Otto in Discord". */
  feature: string;
  relevant: PermissionRule;
};

const bit = (shift: number) => BigInt(1) << BigInt(shift);

/** In the order they're listed to managers. */
export const OTTO_PERMISSIONS: readonly OttoPermission[] = [
  { key: "viewChannel", bit: bit(10), label: "View Channels", feature: "reading and answering messages", relevant: "always" },
  { key: "sendMessages", bit: bit(11), label: "Send Messages", feature: "replies and posts", relevant: "always" },
  { key: "embedLinks", bit: bit(14), label: "Embed Links", feature: "live alerts and summaries", relevant: "always" },
  { key: "readMessageHistory", bit: bit(16), label: "Read Message History", feature: "counting past messages and replies", relevant: "always" },
  { key: "mentionEveryone", bit: bit(17), label: "Mention Everyone", feature: "pinging roles in live alerts", relevant: "alerts" },
  { key: "addReactions", bit: bit(6), label: "Add Reactions", feature: "rating AI replies with reactions", relevant: "ratings" },
  { key: "manageMessages", bit: bit(13), label: "Manage Messages", feature: "taking back old rating reactions", relevant: "ratings" },
  { key: "createPublicThreads", bit: bit(35), label: "Create Public Threads", feature: "Ask Otto in Discord", relevant: "askOtto" },
  { key: "sendMessagesInThreads", bit: bit(38), label: "Send Messages in Threads", feature: "Ask Otto in Discord", relevant: "askOtto" },
]

const ADMINISTRATOR = bit(3)

/** Everything Otto asks for, added up the way Discord's `permissions` parameter wants it. */
export const INVITE_PERMISSIONS: bigint = OTTO_PERMISSIONS.reduce((sum, p) => sum | p.bit, BigInt(0))
export const INVITE_PERMISSIONS_STRING = INVITE_PERMISSIONS.toString()

/**
 * The permissions on Otto's role (as Discord's bitfield, in a string) that the
 * list asks for and it doesn't have. Administrator has all of them. Nothing is
 * missing when the bitfield isn't known yet.
 */
export function missingPermissions(botPermissionsBitfield: string | undefined): OttoPermission[] {
  if (botPermissionsBitfield === undefined) return []
  let have: bigint
  try {
    have = BigInt(botPermissionsBitfield)
  } catch {
    return []
  }
  if ((have & ADMINISTRATOR) === ADMINISTRATOR) return []
  return OTTO_PERMISSIONS.filter((p) => (have & p.bit) !== p.bit)
}

/**
 * Discord's "add to server" link. `guildId` preselects a server and hides
 * Discord's server dropdown. `redirectUri` brings the person back to the
 * dashboard afterwards (it must be listed under OAuth2 > Redirects in the
 * Developer Portal) and also shares their server list with the dashboard.
 * Authorizing again for a server that has Otto adds any new permissions to its
 * Otto role.
 */
export function inviteLink(options: { clientId: string; guildId?: string; redirectUri?: string }) {
  const params = new URLSearchParams({
    client_id: options.clientId,
    scope: "bot applications.commands",
    permissions: INVITE_PERMISSIONS_STRING,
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
