import {
  ActionRowBuilder,
  ButtonBuilder,
  ButtonStyle,
  PermissionFlagsBits,
  type Guild,
  type GuildTextBasedChannel,
} from "discord.js";
import { inviteLink } from "@repo/backend/convex/lib/permissions";
import { api, convex, secret } from "./convex";
import { env } from "./env";

/** Who to point people to when Otto is missing a permission. */
export const PERMISSION_APPROVER = "Someone with Manage Server can update Otto's permissions.";

/**
 * An "Update permissions" link button for Otto's "I can't do that here" replies.
 * It opens Discord's authorize page for Otto in this server, with every
 * permission Otto asks for (lib/permissions.ts). Someone with Manage Server
 * approving it adds the missing ones to Otto's role.
 */
export function updatePermissionsRow(guildId: string, clientId: string = env.discordClientId) {
  return new ActionRowBuilder<ButtonBuilder>().addComponents(
    new ButtonBuilder()
      .setStyle(ButtonStyle.Link)
      .setLabel("Update permissions")
      .setURL(inviteLink({ clientId, guildId })),
  );
}

/** A reply saying what Otto can't do for want of a permission, with who can fix it and the button. */
export function missingPermissionReply(content: string, guildId: string) {
  return { content: `${content} ${PERMISSION_APPROVER}`, components: [updatePermissionsRow(guildId)] };
}

export function canReplyIn(channel: GuildTextBasedChannel) {
  const me = channel.guild.members.me;
  const send = channel.isThread() ? PermissionFlagsBits.SendMessagesInThreads : PermissionFlagsBits.SendMessages;
  return !!me && !!channel.permissionsFor(me)?.has([send, PermissionFlagsBits.ReadMessageHistory]);
}

// ------------------------------------------------------------ telling the backend

/** What the backend was last told for each server, so only changes are sent. */
const reported = new Map<string, string>();

/**
 * Otto's permissions in a server from its own role (not channel overrides), as
 * Discord's bitfield in a string. Undefined if Otto's member isn't known.
 */
export function botPermissions(guild: Pick<Guild, "members">) {
  return guild.members.me?.permissions.bitfield.toString();
}

type Send = (guildId: string, permissions: string) => Promise<unknown>;

const sendToBackend: Send = (guildId, permissions) =>
  convex().mutation(api.guilds.reportBotPermissions, { secret: secret(), guildId, permissions });

/**
 * Tell the backend Otto's permissions in `guild`, if they changed since the
 * last time (the first report after startup always goes). The dashboard shows
 * managers what's missing from this. A failed report is tried again next time.
 */
export async function reportPermissions(guild: Pick<Guild, "id" | "members">, send: Send = sendToBackend) {
  const permissions = botPermissions(guild);
  if (permissions === undefined || reported.get(guild.id) === permissions) return;
  try {
    await send(guild.id, permissions);
    reported.set(guild.id, permissions);
  } catch (error) {
    console.warn(`Couldn't report Otto's permissions for ${guild.id}`, error);
  }
}

/** Otto left a server: report afresh if it comes back. */
export function forgetPermissions(guildId: string) {
  reported.delete(guildId);
}
