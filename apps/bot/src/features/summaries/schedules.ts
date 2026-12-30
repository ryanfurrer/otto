/**
 * /auto-summary run: post a scheduled summary now (bot managers). They're set up
 * on the dashboard's Summaries page or with /setup. Convex runs and posts them.
 */
import { InteractionContextType, MessageFlags, PermissionFlagsBits, SlashCommandBuilder, type Guild } from "discord.js";
import type { FunctionReturnType } from "convex/server";
import { describeSchedule } from "@repo/backend/convex/lib/schedule";
import { api, botAuth, convex } from "../../core/convex";
import { env } from "../../core/env";
import { UserError } from "../../core/errors";
import type { SlashCommand } from "../../core/types";

type ScheduleRow = FunctionReturnType<typeof api.autoSummaries.list>["schedules"][number];

function label(s: ScheduleRow, guild: Guild) {
  const name = guild.channels.cache.get(s.channelId)?.name ?? "unknown channel";
  return `#${name}: ${describeSchedule(s)}${s.enabled ? "" : " (paused)"}`;
}

export const autoSummary: SlashCommand = {
  data: new SlashCommandBuilder()
    .setName("auto-summary")
    .setDescription("Scheduled summaries (server admins).")
    .setContexts(InteractionContextType.Guild)
    .setDefaultMemberPermissions(PermissionFlagsBits.ManageGuild)
    .addSubcommand((s) =>
      s
        .setName("run")
        .setDescription("Post a scheduled summary now, covering everything since the last one.")
        .addStringOption((o) =>
          o.setName("schedule").setDescription("Which scheduled summary to post").setRequired(true).setAutocomplete(true),
        ),
    ),

  async autocomplete(interaction) {
    const typed = interaction.options.getFocused().toLowerCase();
    const { schedules } = await convex().query(api.autoSummaries.list, {
      guildId: interaction.guildId,
      bot: botAuth(interaction),
    });
    await interaction.respond(
      schedules
        .map((s) => ({ name: label(s, interaction.guild).slice(0, 100), value: s._id }))
        .filter((choice) => choice.name.toLowerCase().includes(typed))
        .slice(0, 25),
    );
  },

  async execute(interaction) {
    const base = { guildId: interaction.guildId, bot: botAuth(interaction) };
    const { schedules } = await convex().query(api.autoSummaries.list, base);
    if (schedules.length === 0) {
      throw new UserError(
        `This server has no scheduled summaries. Add one on the [dashboard](<${env.dashboardUrl}/g/${interaction.guildId}/summaries>) or with \`/setup\`.`,
      );
    }
    const id = interaction.options.getString("schedule", true);
    const schedule = schedules.find((s) => s._id === id);
    if (!schedule) throw new UserError("That schedule wasn't found. Pick one from the suggestions.");
    await convex().mutation(api.autoSummaries.runNow, { ...base, scheduleId: schedule._id });
    const posts = schedule.postChannelIds.length ? schedule.postChannelIds.map((c) => `<#${c}>`).join(" ") : "that channel";
    await interaction.reply({
      content: `On it. The summary of <#${schedule.channelId}> will post in ${posts} in a moment (unless there are fewer than ${schedule.minMessages} new messages).`,
      flags: MessageFlags.Ephemeral,
      allowedMentions: { parse: [] },
    });
  },
};
