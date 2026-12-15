import {
  EmbedBuilder,
  InteractionContextType,
  SlashCommandBuilder,
  type ChatInputCommandInteraction,
} from "discord.js";
import { api, convex, secret } from "../../core/convex";
import { env } from "../../core/env";
import type { GuildCommandSource, SlashCommand } from "../../core/types";
import { watchTrackers, type LiveTracker } from "./live";
import { PERIOD_CHOICES, medal, trackerLabel, type PeriodValue } from "./shared";

/** One leaderboard command per enabled tracker: /kudos, /bans, ... */
function leaderboardCommand(tracker: LiveTracker): SlashCommand {
  return {
    data: new SlashCommandBuilder()
      .setName(tracker.key)
      .setDescription(`${trackerLabel(tracker)} leaderboard`.slice(0, 100))
      .setContexts(InteractionContextType.Guild)
      .addStringOption((o) =>
        o
          .setName("period")
          .setDescription("Time period (default: all-time)")
          .addChoices(...PERIOD_CHOICES),
      ),
    execute: (interaction) => showLeaderboard(interaction, tracker),
  };
}

async function showLeaderboard(interaction: ChatInputCommandInteraction<"cached">, tracker: LiveTracker) {
  await interaction.deferReply();
  const period = (interaction.options.getString("period") ?? "all") as PeriodValue;
  const board = await convex().query(api.leaderboards.get, {
    botSecret: secret(),
    guildId: interaction.guildId,
    tracker: tracker.key,
    period,
    limit: 10,
  });
  // Opens the web leaderboard on this same tracker and period.
  const url =
    `${env.dashboardUrl}/leaderboard/${interaction.guildId}` +
    `?tracker=${encodeURIComponent(board.tracker.key)}&period=${period}`;

  const lines = board.entries.map((e) => `${medal(e.rank)} <@${e.userId}> (**${e.count}**)`);
  if (lines.length === 0) {
    lines.push(
      tracker.kind === "phrase"
        ? `Nobody has said ${tracker.phrases.map((p) => `"${p}"`).join(" or ")} yet.`
        : `Nobody yet. React to a message with ${board.tracker.emojiDisplay} to get started!`,
    );
  }
  // Everyone here is a member, so the link works unless only managers can see it.
  if (board.leaderboardVisibility !== "managers") lines.push("", `[Full leaderboard ↗](${url})`);

  const embed = new EmbedBuilder()
    // The period sits in small text above the title, e.g. "Week of Dec 14, 2026".
    .setAuthor({ name: board.label })
    .setTitle(`${board.tracker.emojiDisplay} ${board.tracker.name}`)
    .setDescription([...(board.tracker.description ? [`-# ${board.tracker.description}`, ""] : []), ...lines].join("\n"))
    .setColor(0x5865f2);

  await interaction.editReply({ embeds: [embed], allowedMentions: { parse: [] } });
}

/** Keeps each server's tracker commands in step with Convex, including dashboard edits. */
export const leaderboardCommands: GuildCommandSource = {
  start(_client, set) {
    let previous = new Set<string>();
    watchTrackers((guilds) => {
      const current = new Set<string>();
      for (const { guildId, trackers } of guilds) {
        current.add(guildId);
        set(guildId, trackers.map(leaderboardCommand));
      }
      // Servers that went inactive lose their tracker commands.
      for (const guildId of previous) if (!current.has(guildId)) set(guildId, []);
      previous = current;
    });
  },
};
