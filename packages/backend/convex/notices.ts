/**
 * Delivering notices: the post in a server's notices channel, and DMs. The
 * center (lib/noticeCenter.ts) decides who and when and schedules these;
 * this module only talks to Discord, the same way reminders do.
 *
 * Neither makes a notice of its own when it fails: if Otto can't post in the
 * notices channel, the problem still shows in the dashboard, and telling
 * people about that would only loop.
 */
import { v } from "convex/values";
import { internal } from "./_generated/api";
import { internalQuery } from "./_generated/server";
import { internalAction } from "./lib/reportError";
import { fetchMemberAccess, postMessage } from "./lib/discord";
import { requireEnv, optionalEnv } from "./lib/env";
import { getGuild } from "./lib/functions";
import { inviteLink } from "./lib/permissions";
import { sendDm } from "./notify";

/** Otto's post in the notices channel: plain text, and for permission problems a link button to update them. */
export const postToChannel = internalAction({
  args: {
    guildId: v.string(),
    channelId: v.string(),
    content: v.string(),
    updatePermissions: v.boolean(),
  },
  handler: async (_ctx, { guildId, channelId, content, updatePermissions }) => {
    try {
      await postMessage(channelId, {
        content,
        allowed_mentions: { parse: [] },
        ...(updatePermissions
          ? {
              components: [
                {
                  type: 1,
                  components: [
                    {
                      type: 2,
                      style: 5,
                      label: "Update permissions",
                      url: inviteLink({ clientId: requireEnv("AUTH_DISCORD_CLIENT_ID"), guildId }),
                    },
                  ],
                },
              ],
            }
          : {}),
      });
    } catch (error) {
      console.warn(`Couldn't post a notice in ${channelId}`, error);
    }
  },
});

export const dmContext = internalQuery({
  args: { guildId: v.string() },
  handler: async (ctx, { guildId }) => {
    const guild = await getGuild(ctx, guildId);
    if (!guild?.active) return null;
    return { name: guild.name, managerRoleIds: guild.managerRoleIds };
  },
});

/**
 * DM a manager who asked for it. Checks with Discord that they still manage
 * the server first: the dashboard's cache of who does can be days old, and
 * someone who's lost the role shouldn't hear about a server they can't fix.
 * A closed DM is remembered (see notify.ts) and the bell still has it.
 */
export const dmManager = internalAction({
  args: {
    userId: v.string(),
    guildId: v.string(),
    title: v.string(),
    body: v.optional(v.string()),
    href: v.string(),
  },
  handler: async (ctx, { userId, guildId, title, body, href }) => {
    try {
      const guild = await ctx.runQuery(internal.notices.dmContext, { guildId });
      if (!guild) return;
      const access = await fetchMemberAccess(guildId, userId);
      const canManage = access.isMember && (access.isAdmin || access.roleIds.some((r) => guild.managerRoleIds.includes(r)));
      if (!canManage) {
        await ctx.runMutation(internal.access.writePermission, {
          guildId,
          discordId: userId,
          isMember: access.isMember,
          canManage: false,
          isAdmin: access.isAdmin,
        });
        return;
      }
      const site = (optionalEnv("SITE_URL") ?? "http://localhost:3000").replace(/\/$/, "");
      await sendDm(ctx, userId, {
        content: `**${guild.name}**\n${title}.${body ? ` ${body}` : ""}\n[Open in the dashboard](<${site}${href}>)`,
        allowed_mentions: { parse: [] },
      });
    } catch (error) {
      console.warn(`Couldn't DM a notice to ${userId}`, error);
    }
  },
});

/** Whether Otto is still out of a server, so a DM about it isn't sent after it came back (or after the server was erased). */
export const leftContext = internalQuery({
  args: { guildId: v.string() },
  handler: async (ctx, { guildId }) => {
    const guild = await getGuild(ctx, guildId);
    return guild !== null && !guild.active;
  },
});

/**
 * DM someone about a server they're a member of, not one they manage (a notice
 * made by `raiseUserNotices`). Nothing to check with Discord about their
 * access: the notice is about their own saved messages. Skipped when Otto came
 * back in the meantime. A closed DM is remembered (see notify.ts) and the bell
 * still has it.
 */
export const dmMember = internalAction({
  args: {
    userId: v.string(),
    guildId: v.string(),
    title: v.string(),
    body: v.optional(v.string()),
    href: v.string(),
  },
  handler: async (ctx, { userId, guildId, title, body, href }) => {
    try {
      if (!(await ctx.runQuery(internal.notices.leftContext, { guildId }))) return;
      const site = (optionalEnv("SITE_URL") ?? "http://localhost:3000").replace(/\/$/, "");
      await sendDm(ctx, userId, {
        content: `${title}.${body ? ` ${body}` : ""}\n[Open your saved messages](<${site}${href}>)`,
        allowed_mentions: { parse: [] },
      });
    } catch (error) {
      console.warn(`Couldn't DM a notice to ${userId}`, error);
    }
  },
});
