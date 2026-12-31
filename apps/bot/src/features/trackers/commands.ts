import { EmbedBuilder, InteractionContextType, SlashCommandBuilder } from "discord.js";
import { api, convex, secret } from "../../core/convex";
import type { SlashCommand } from "../../core/types";
import { leadsLine } from "./matchups";

/** The most fields Discord takes in one embed. It refuses the whole message over that. */
const MAX_FIELDS = 25;

const stats: SlashCommand = {
  data: new SlashCommandBuilder()
    .setName("stats")
    .setDescription("Show someone's counts for every tracker.")
    .setContexts(InteractionContextType.Guild)
    .addUserOption((o) => o.setName("user").setDescription("Who (default: you)")),
  async execute(interaction) {
    const user = interaction.options.getUser("user") ?? interaction.user;
    const result = await convex().query(api.leaderboards.userStats, {
      botSecret: secret(),
      guildId: interaction.guildId,
      userId: user.id,
    });
    const member = interaction.options.getMember("user") ?? (user.id === interaction.user.id ? interaction.member : null);
    const embed = new EmbedBuilder()
      .setAuthor({
        name: member?.displayName ?? user.displayName,
        iconURL: (member ?? user).displayAvatarURL(),
      })
      .setColor(0x5865f2);
    if (result.stats.length === 0) embed.setDescription("This server has no trackers yet.");
    for (const { tracker, counts } of result.stats) {
      embed.addFields({
        name: `${tracker.emojiDisplay} ${tracker.name}`,
        value: `**${counts.day}** today, **${counts.week}** this week, **${counts.month}** this month, **${counts.year}** this year, **${counts.all}** all time`,
      });
    }
    // Every tracker comes first. A server with 25 of them has no room left for matchups.
    for (const entry of result.matchups.slice(0, MAX_FIELDS - result.stats.length)) {
      embed.addFields({ name: `${entry.matchup.emojiDisplay} ${entry.matchup.name}`, value: leadsLine(entry) });
    }
    await interaction.reply({ embeds: [embed] });
  },
};

export const trackerCommands = [stats];
