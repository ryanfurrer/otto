import { ActionRowBuilder, ButtonBuilder, ButtonStyle } from "discord.js";
import { inviteLink } from "@repo/backend/convex/lib/permissions";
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
