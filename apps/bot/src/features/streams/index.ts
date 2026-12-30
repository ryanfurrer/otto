import {
  ChannelType,
  type GuildBasedChannel,
  InteractionContextType,
  MessageFlags,
  PermissionFlagsBits,
  SlashCommandBuilder,
} from "discord.js";
import { cantPostInText, missingPostPermissions } from "@repo/backend/convex/lib/postProblems";
import { PLATFORM_NAMES } from "@repo/backend/convex/lib/streamTemplates";
import { api, botAuth, convex } from "../../core/convex";
import { UserError } from "../../core/errors";
import type { Feature, SlashCommand } from "../../core/types";

/** "@everyone and <@&1>": the guild id stands for @everyone. */
function mentions(roleIds: string[], guildId: string) {
  return roleIds.map((id) => (id === guildId ? "@everyone" : `<@&${id}>`)).join(" and ");
}

const streams: SlashCommand = {
  data: new SlashCommandBuilder()
    .setName("streams")
    .setDescription("Twitch and YouTube live alerts (server admins).")
    .setContexts(InteractionContextType.Guild)
    .setDefaultMemberPermissions(PermissionFlagsBits.ManageGuild)
    .addSubcommand((s) =>
      s
        .setName("add")
        .setDescription("Post an alert when a Twitch or YouTube channel goes live.")
        .addStringOption((o) =>
          o
            .setName("url")
            .setDescription("Channel link, e.g. https://twitch.tv/name or https://youtube.com/@name")
            .setRequired(true),
        )
        .addChannelOption((o) =>
          o
            .setName("channel")
            .setDescription("Where to post (default: the server's live alert channel, or this channel)")
            .addChannelTypes(ChannelType.GuildText, ChannelType.GuildAnnouncement),
        )
        .addRoleOption((o) => o.setName("ping").setDescription("Role to ping"))
        .addRoleOption((o) => o.setName("also-ping").setDescription("Another role to ping (more on the dashboard)"))
        .addStringOption((o) =>
          o
            .setName("message")
            .setDescription("Custom text. Use {streamer}, {title}, {game}, {url}")
            .setMaxLength(500),
        ),
    )
    .addSubcommand((s) =>
      s
        .setName("remove")
        .setDescription("Remove a streamer's live alerts.")
        .addStringOption((o) =>
          o.setName("streamer").setDescription("Whose live alerts to remove").setRequired(true).setAutocomplete(true),
        ),
    )
    .addSubcommand((s) => s.setName("list").setDescription("List streamers with live alerts.")),

  async autocomplete(interaction) {
    const typed = interaction.options.getFocused().toLowerCase();
    const subs = await convex().query(api.streams.list, {
      guildId: interaction.guildId,
      bot: botAuth(interaction),
    });
    await interaction.respond(
      subs
        .filter(
          (s) =>
            s.source &&
            (s.source.login.includes(typed) || s.source.displayName.toLowerCase().includes(typed)),
        )
        .slice(0, 25)
        .map((s) => ({
          name: `${s.source!.displayName} (${PLATFORM_NAMES[s.source!.platform]})`,
          value: `${s.source!.platform}:${s.source!.login}`,
        })),
    );
  },

  async execute(interaction) {
    const base = { guildId: interaction.guildId, bot: botAuth(interaction) };
    switch (interaction.options.getSubcommand()) {
      case "add": {
        await interaction.deferReply({ flags: MessageFlags.Ephemeral });
        const me = interaction.guild.members.me;
        // What Otto is missing in a channel (View Channel, Send Messages, Embed Links), by name.
        const missingIn = (c: GuildBasedChannel) =>
          me ? missingPostPermissions(c.permissionsFor(me)?.bitfield ?? BigInt(0)) : [];

        let channel = interaction.options.getChannel("channel");
        // No channel given: the server's default, unless Otto can't post there.
        // A deleted default counts as none, so this channel is used without a note.
        let note = "";
        if (!channel) {
          const { liveAlertChannelId } = await convex().query(api.guilds.getSettings, base);
          const fallback = liveAlertChannelId ? interaction.guild.channels.cache.get(liveAlertChannelId) : undefined;
          if (fallback) {
            const postsHere =
              fallback.type === ChannelType.GuildText || fallback.type === ChannelType.GuildAnnouncement;
            const missing = missingIn(fallback);
            if (postsHere && missing.length === 0) {
              channel = fallback;
            } else if (missing.length > 0) {
              note = ` Otto used this channel instead of the default one. ${cantPostInText(`<#${fallback.id}>`, missing)}`;
            } else {
              note = ` Otto can't post in <#${fallback.id}>, the default live alert channel, so it used this channel instead.`;
            }
          }
        }
        channel ??= interaction.channel;
        if (!channel) throw new UserError("Pick a channel to post in.");
        const missing = missingIn(channel);
        if (missing.length > 0) throw new UserError(cantPostInText(`<#${channel.id}>`, missing));
        const roles = [interaction.options.getRole("ping"), interaction.options.getRole("also-ping")]
          .filter((r) => r !== null)
          .map((r) => r.id);
        const pingRoleIds = [...new Set(roles)];
        const result = await convex().action(api.streams.add, {
          ...base,
          url: interaction.options.getString("url", true),
          channelId: channel.id,
          pingRoleIds,
          template: interaction.options.getString("message") ?? undefined,
        });
        return interaction.editReply(
          `${result.alreadyFollowing ? "Updated" : "Added"} **${result.displayName}** on ${PLATFORM_NAMES[result.platform]}: alerts go to <#${channel.id}>` +
            (pingRoleIds.length ? `, pinging ${mentions(pingRoleIds, interaction.guildId)}` : "") +
            "." +
            note,
        );
      }
      case "remove": {
        const login = interaction.options.getString("streamer", true);
        const sub = await convex().query(api.streams.findByLogin, { ...base, login });
        if (!sub) throw new UserError(`There's no live alert for "${login.replace(/^(twitch|youtube):/, "")}" in this server. See them all with \`/streams list\`.`);
        await convex().mutation(api.streams.remove, { ...base, subscriptionId: sub._id });
        return interaction.reply({
          content: `Removed **${sub.source?.displayName ?? login}** from live alerts.`,
          flags: MessageFlags.Ephemeral,
        });
      }
      case "list": {
        const subs = await convex().query(api.streams.list, base);
        const lines = subs.map(
          (s) =>
            `${s.source?.isLive ? "🔴 Live" : "⚫ Offline"} [${s.source?.displayName}](<${s.source?.isLive ? s.source.liveUrl : s.source?.url}>) (${s.source ? PLATFORM_NAMES[s.source.platform] : "?"}), posts in <#${s.channelId}>` +
            (s.pingRoleIds.length ? ` (pings ${mentions(s.pingRoleIds, interaction.guildId)})` : ""),
        );
        return interaction.reply({
          content: lines.length ? lines.join("\n") : "No live alerts yet. Try `/streams add`.",
          flags: MessageFlags.Ephemeral,
          allowedMentions: { parse: [] },
        });
      }
    }
  },
};

/** Live notifications. Delivery itself happens in Convex (Twitch and YouTube webhooks → Discord REST). */
export const streamAlerts: Feature = {
  name: "streams",
  commands: [streams],
};
