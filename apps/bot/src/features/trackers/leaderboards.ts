import {
  EmbedBuilder,
  InteractionContextType,
  SlashCommandBuilder,
  type ChatInputCommandInteraction,
} from "discord.js";
import { matchText } from "@repo/backend/convex/lib/pattern";
import { api, convex, secret } from "../../core/convex";
import { env } from "../../core/env";
import type { GuildCommandSource, SlashCommand } from "../../core/types";
import { emojiCounts, emojiTotalsLine } from "./emoji-counts";
import { watchTrackers, type LiveGuild, type LiveTracker } from "./live";
import { matchupCommands, watchMatchups } from "./matchups";
import { PERIOD_CHOICES, medal, trackerLabel, type PeriodValue } from "./shared";

type View = "top" | "reactors" | "sounds";

/**
 * One leaderboard command per enabled tracker: /kudos, /bans, ... Reaction
 * trackers that show top reactors get a `view` option too, and so do soundboard
 * trackers (top players, or the sounds played the most).
 */
function leaderboardCommand(tracker: LiveTracker): SlashCommand {
  const data = new SlashCommandBuilder()
    .setName(tracker.key)
    .setDescription(`${trackerLabel(tracker)} leaderboard`.slice(0, 100))
    .setContexts(InteractionContextType.Guild)
    .addStringOption((o) =>
      o
        .setName("period")
        .setDescription("Time period (default: all time)")
        .addChoices(...PERIOD_CHOICES),
    );
  if (tracker.showTopReactors) {
    data.addStringOption((o) =>
      o
        .setName("view")
        .setDescription("Who got the most, or who reacted the most (default: top)")
        .addChoices({ name: "Top", value: "top" }, { name: "Top reactors", value: "reactors" }),
    );
  }
  if (tracker.kind === "soundboard") {
    data.addStringOption((o) =>
      o
        .setName("view")
        .setDescription("Who plays the most, or which sounds are played the most (default: top players)")
        .addChoices({ name: "Top players", value: "top" }, { name: "Top sounds", value: "sounds" }),
    );
  }
  return { data, execute: (interaction) => showLeaderboard(interaction, tracker) };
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
    view: (interaction.options.getString("view") ?? "top") as View,
  });
  const reactors = board.view === "reactors";
  const sounds = board.view === "sounds";
  // Opens the web leaderboard on this same tracker, period and view.
  const url =
    `${env.dashboardUrl}/hub/${interaction.guildId}` +
    `?tracker=${encodeURIComponent(board.tracker.key)}&period=${period}${reactors ? "&view=reactors" : sounds ? "&view=sounds" : ""}`;

  // Trackers that count more than one emoji show which, and each person's breakdown.
  const emojis = board.tracker.emojis;
  const breakdown = emojis.length > 1;
  // Soundboard trackers show each person's top 3 sounds (emoji, or name without one), then other servers' sounds.
  const bySound = (sounds: { id: string; name: string; emoji?: string; count: number }[] | undefined) => {
    const named = (sounds ?? []).filter((s) => s.id !== "other").slice(0, 3);
    const other = (sounds ?? []).find((s) => s.id === "other");
    return [...named, ...(other ? [other] : [])].map((s) => `${s.emoji ?? s.name} ${s.count}`).join("  ");
  };
  // "🙌 412  👏 98 across everyone" in this period, for trackers with more than one
  // emoji. None for a board without totals, like a period from before a second emoji.
  const totals = emojiTotalsLine(emojis, board.emojiTotals);
  const rows = (withBreakdown: boolean) =>
    board.entries.map((e) => {
      const line = `${medal(e.rank)} <@${e.userId}> (**${e.count}**)`;
      const parts = !withBreakdown ? "" : "sounds" in e ? bySound(e.sounds) : emojiCounts(emojis, e.emojis);
      return parts ? `${line}\n-# ${parts}` : line;
    });
  // Top sounds: each sound's plays, and the people who played it the most.
  const soundRows = (withPlayers: boolean) =>
    (board.sounds ?? []).map((s) => {
      const line = `${medal(s.rank)} ${s.emoji ? `${s.emoji} ` : ""}${s.name} (**${s.count}**)`;
      const who = s.players.map((p) => `<@${p.userId}> ${p.count}`).join("  ");
      return withPlayers && who ? `${line}\n-# ${who}` : line;
    });
  // Lots of server emoji or long sound names could pass Discord's 4096-character limit: drop the breakdowns then.
  let lines = sounds ? soundRows(true) : rows(breakdown || tracker.kind === "soundboard");
  if (lines.join("\n").length > 3500) lines = sounds ? soundRows(false) : rows(false);
  if (lines.length === 0 && period !== "all") {
    const when = PERIOD_CHOICES.find((choice) => choice.value === period)!.name.toLowerCase();
    lines.push(`Nothing counted ${when} yet. Choose All time to see the full board.`);
  }
  if (lines.length === 0) {
    lines.push(
      sounds
        ? "No sounds yet. Play a soundboard sound in voice to get started!"
        : reactors
        ? `Nobody has reacted with ${board.tracker.emojiDisplay} yet.`
        : tracker.kind === "phrase"
          ? tracker.pattern
            ? `No messages ${matchText(tracker, true)} yet.`
            : `Nobody has said ${tracker.phrases.map((p) => `"${p}"`).join(" or ")} yet.`
          : tracker.kind === "soundboard"
            ? "Nobody yet. Play a soundboard sound in voice to get started!"
          : tracker.kind === "emojiUse"
            ? `Nobody yet. Use ${board.tracker.emojiDisplay} in a message to get started!`
            : `Nobody yet. React to a message with ${board.tracker.emojiDisplay} to get started!`,
    );
  }
  // Everyone here is a member, so the link works unless only managers can see it.
  if (board.leaderboardVisibility !== "managers") lines.push("", `[Full leaderboard on the dashboard](${url})`);

  const embed = new EmbedBuilder()
    // The period sits in small text above the title, e.g. "Week of Dec 14, 2026".
    .setAuthor({ name: board.label })
    .setTitle(`${board.tracker.emojiDisplay} ${board.tracker.name}`)
    .setDescription(
      [
        ...(reactors ? ["-# Top reactors: who reacted the most"] : []),
        ...(sounds ? ["-# Top sounds: the sounds played the most, and who played them"] : []),
        ...(board.catchingUp ? ["-# Still counting reactions from before this was turned on."] : []),
        ...(board.tracker.description ? [`-# ${board.tracker.description}`] : []),
        ...(breakdown ? [`-# Counts ${emojis.map((e) => e.emojiDisplay).join(" ")}`] : []),
        ...(totals ? [totals] : []),
        ...(reactors || sounds || board.tracker.description || breakdown ? [""] : []),
        ...lines,
      ].join("\n"),
    )
    .setColor(0x5865f2);

  await interaction.editReply({ embeds: [embed], allowedMentions: { parse: [] } });
}

/**
 * Keeps each server's tracker and matchup commands in step with Convex, including dashboard edits.
 * Matchups wait for the trackers, never the other way around.
 */
export const leaderboardCommands: GuildCommandSource = {
  start(_client, set) {
    let guilds: LiveGuild[] | undefined;
    let matchups = new Map<string, SlashCommand[]>();
    const update = () => {
      if (!guilds) return;
      set(
        new Map(
          guilds.map(({ guildId, trackers }) => [
            guildId,
            [...trackers.map(leaderboardCommand), ...(matchups.get(guildId) ?? [])],
          ]),
        ),
      );
    };
    watchTrackers((latest) => {
      guilds = latest;
      update();
    });
    watchMatchups((latest) => {
      matchups = new Map(latest.map((g) => [g.guildId, matchupCommands(g.matchups)]));
      update();
    });
  },
};
