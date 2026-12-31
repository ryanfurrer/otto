import { EmbedBuilder, InteractionContextType, SlashCommandBuilder } from "discord.js";
import type { FunctionReturnType } from "convex/server";
import { api, convex, convexLive, secret } from "../../core/convex";
import { env } from "../../core/env";
import { reportError } from "../../core/report";
import type { SlashCommand } from "../../core/types";
import { PERIOD_CHOICES, medal, trackerLabel, type PeriodValue } from "./shared";

export type LiveMatchups = FunctionReturnType<typeof api.matchups.liveForBot>;
type LiveMatchup = LiveMatchups[number]["matchups"][number];
type Board = FunctionReturnType<typeof api.leaderboards.matchup>;
type MemberMatchup = FunctionReturnType<typeof api.leaderboards.userStats>["matchups"][number];

/** People listed on each side. An embed field holds 1,024 characters, and five rows with custom emoji always fit. */
const PEOPLE_PER_SIDE = 5;
const SIDES = ["first", "second"] as const;

/**
 * Call `listener` with every server's matchups whenever they change. They have their own
 * subscription so that one failing leaves the trackers' (live.ts) running.
 */
export function watchMatchups(listener: (guilds: LiveMatchups) => void) {
  convexLive().onUpdate(api.matchups.liveForBot, { secret: secret() }, listener, (error) =>
    reportError("Matchup subscription failed", error),
  );
}

/** One command per matchup, beside the trackers' own: /karma. One Discord wouldn't take is left out. */
export function matchupCommands(matchups: LiveMatchup[]): SlashCommand[] {
  return matchups.flatMap((matchup) => {
    try {
      return [matchupCommand(matchup)];
    } catch (error) {
      reportError("Making a matchup's command failed", error, { matchup: matchup.key });
      return [];
    }
  });
}

function matchupCommand(matchup: LiveMatchup): SlashCommand {
  return {
    data: new SlashCommandBuilder()
      .setName(matchup.key)
      .setDescription(`${trackerLabel(matchup)} matchup`.slice(0, 100))
      .setContexts(InteractionContextType.Guild)
      .addStringOption((o) =>
        o
          .setName("period")
          .setDescription("Time period (default: all time)")
          .addChoices(...PERIOD_CHOICES),
      ),
    async execute(interaction) {
      await interaction.deferReply();
      const period = (interaction.options.getString("period") ?? "all") as PeriodValue;
      const board = await convex().query(api.leaderboards.matchup, {
        botSecret: secret(),
        guildId: interaction.guildId,
        matchup: matchup.key,
        period,
        limit: PEOPLE_PER_SIDE,
      });
      const url =
        `${env.dashboardUrl}/hub/${interaction.guildId}` +
        `?tracker=${encodeURIComponent(board.matchup.key)}&period=${period}`;
      await interaction.editReply({ embeds: [matchupEmbed(board, url)], allowedMentions: { parse: [] } });
    },
  };
}

export function matchupEmbed(board: Board, url: string) {
  const { matchup, even } = board;
  const { first, second, secondWeight } = matchup;
  const intro = [
    ...(matchup.description ? [`-# ${matchup.description}`] : []),
    ...(secondWeight > 1 ? [`-# Each ${second.emojiDisplay} counts as ${secondWeight} ${first.emojiDisplay}`] : []),
  ];
  const score = SIDES.map(
    (side) => `${matchup[side].emojiDisplay} ${matchup[side].name} **${board[side].total.toLocaleString("en-US")}**`,
  ).join(" vs ");
  const links =
    // Everyone here is a member, so the link works unless only managers can see it.
    board.leaderboardVisibility === "managers" ? [] : [`[Full leaderboard on the dashboard](${url})`];

  return new EmbedBuilder()
    .setAuthor({ name: board.label })
    .setTitle(`${matchup.emojiDisplay} ${matchup.name}`)
    .setDescription([...intro, ...(intro.length ? [""] : []), score].join("\n"))
    .addFields(
      ...SIDES.map((side) => ({
        name: `Ahead for ${matchup[side].name}`,
        value:
          board[side].entries
            .map(
              (e) =>
                `${medal(e.rank)} <@${e.userId}> by **${e.lead}**\n` +
                `-# ${first.emojiDisplay} ${e.first}  ${second.emojiDisplay} ${e.second}`,
            )
            .join("\n") || "Nobody yet.",
        inline: true,
      })),
      ...(even > 0 || links.length
        ? [
            {
              name: "\u200b",
              value: [...(even > 0 ? [`${even} ${even === 1 ? "member is" : "members are"} on neither side.`] : []), ...links].join(
                "\n",
              ),
            },
          ]
        : []),
    )
    .setColor(0x5865f2);
}

/** "**3** ahead for Penalties today, even this week, …" for /stats. */
export function leadsLine({ matchup, leads }: MemberMatchup) {
  const lead = (period: PeriodValue) => {
    const { side, lead } = leads[period];
    return side ? `**${lead}** ahead for ${matchup[side].name}` : "even";
  };
  return `${lead("day")} today, ${lead("week")} this week, ${lead("month")} this month, ${lead("year")} this year, ${lead("all")} all time`;
}
