/**
 * /auto-summary: scheduled summaries (bot managers). The dashboard's Summaries
 * page does the same, plus posting in several channels. Convex runs and posts
 * them; the bot only sets them up.
 */
import { ChannelType, InteractionContextType, MessageFlags, PermissionFlagsBits, SlashCommandBuilder, type Guild } from "discord.js";
import type { FunctionReturnType } from "convex/server";
import { describeSchedule, hourLabel, WEEKDAYS } from "@repo/backend/convex/lib/schedule";
import { api, botAuth, convex } from "../../core/convex";
import { UserError } from "../../core/errors";
import type { SlashCommand } from "../../core/types";

type ScheduleRow = FunctionReturnType<typeof api.autoSummaries.list>["schedules"][number];

const TEXT_CHANNELS = [ChannelType.GuildText, ChannelType.GuildAnnouncement] as const;
const HOURS = Array.from({ length: 24 }, (_, hour) => ({ name: hourLabel(hour), value: hour }));
const DAYS = WEEKDAYS.map((name, value) => ({ name, value }));

function label(s: ScheduleRow, guild: Guild) {
  const name = guild.channels.cache.get(s.channelId)?.name ?? "unknown channel";
  return `#${name}: ${describeSchedule(s)}${s.enabled ? "" : " (paused)"}`;
}

function line(s: ScheduleRow) {
  const posts = s.postChannelIds.length ? s.postChannelIds.map((id) => `<#${id}>`).join(" ") : "the same channel";
  const next = s.enabled && s.nextRunAt ? `next <t:${Math.floor(s.nextRunAt / 1000)}:R>` : "**paused**";
  const last = !s.lastRun
    ? ""
    : s.lastRun.status === "posted"
      ? `, last posted <t:${Math.floor(s.lastRun.at / 1000)}:R>`
      : s.lastRun.status === "skipped"
        ? `, last skipped (only ${s.lastRun.messageCount} new messages)`
        : `, last failed: ${s.lastRun.error}`;
  return `<#${s.channelId}>: ${describeSchedule(s)}, posts in ${posts} (${next}${last})`;
}

const scheduleOption = (o: import("discord.js").SlashCommandStringOption) =>
  o.setName("schedule").setDescription("The scheduled summary").setRequired(true).setAutocomplete(true);

export const autoSummary: SlashCommand = {
  data: new SlashCommandBuilder()
    .setName("auto-summary")
    .setDescription("Summarize a channel every day or week (bot managers).")
    .setContexts(InteractionContextType.Guild)
    .setDefaultMemberPermissions(PermissionFlagsBits.ManageGuild)
    .addSubcommand((s) =>
      s
        .setName("add")
        .setDescription("Post a summary of a channel on a schedule.")
        .addStringOption((o) =>
          o
            .setName("every")
            .setDescription("How often")
            .setRequired(true)
            .addChoices({ name: "day", value: "daily" }, { name: "week", value: "weekly" }),
        )
        .addIntegerOption((o) =>
          o.setName("time").setDescription("When, in the server's timezone").setRequired(true).addChoices(...HOURS),
        )
        .addIntegerOption((o) =>
          o.setName("day").setDescription("Weekly: which day (default: Monday)").addChoices(...DAYS),
        )
        .addChannelOption((o) =>
          o.setName("channel").setDescription("The channel to summarize (default: this one)").addChannelTypes(...TEXT_CHANNELS),
        )
        .addChannelOption((o) =>
          o
            .setName("post-in")
            .setDescription("Where to post it (default: the summarized channel). The dashboard can post in several.")
            .addChannelTypes(...TEXT_CHANNELS),
        )
        .addIntegerOption((o) =>
          o
            .setName("min-messages")
            .setDescription("Skip it when fewer new messages than this (default: 10)")
            .setMinValue(1)
            .setMaxValue(500),
        ),
    )
    .addSubcommand((s) => s.setName("list").setDescription("List this server's scheduled summaries."))
    .addSubcommand((s) =>
      s.setName("run").setDescription("Post one now, covering everything since the last.").addStringOption(scheduleOption),
    )
    .addSubcommand((s) => s.setName("pause").setDescription("Stop one for now.").addStringOption(scheduleOption))
    .addSubcommand((s) => s.setName("resume").setDescription("Start a paused one again.").addStringOption(scheduleOption))
    .addSubcommand((s) => s.setName("remove").setDescription("Remove a scheduled summary.").addStringOption(scheduleOption)),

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
    const reply = (content: string) =>
      interaction.reply({ content, flags: MessageFlags.Ephemeral, allowedMentions: { parse: [] } });
    const sub = interaction.options.getSubcommand();

    if (sub === "add") {
      await interaction.deferReply({ flags: MessageFlags.Ephemeral });
      const channelId = interaction.options.getChannel("channel")?.id ?? interaction.channelId;
      const postIn = interaction.options.getChannel("post-in");
      const frequency = interaction.options.getString("every", true) as "daily" | "weekly";
      const hour = interaction.options.getInteger("time", true);
      const weekday = interaction.options.getInteger("day") ?? undefined;
      const { scheduleId } = await convex().action(api.autoSummaries.save, {
        ...base,
        channelId,
        postChannelIds: postIn ? [postIn.id] : [],
        frequency,
        hour,
        weekday,
        minMessages: interaction.options.getInteger("min-messages") ?? undefined,
      });
      const { schedules } = await convex().query(api.autoSummaries.list, base);
      const minMessages = schedules.find((s) => s._id === scheduleId)?.minMessages;
      return interaction.editReply({
        content:
          `Scheduled: a summary of <#${channelId}> ${describeSchedule({ frequency, hour, weekday }).replace(/^Every/, "every").replace(/^(\w+days)/, "on $1")}` +
          `${postIn && postIn.id !== channelId ? `, posted in <#${postIn.id}>` : ""}. ` +
          (minMessages ? `It's skipped when fewer than ${minMessages} new messages came in. ` : "") +
          "Times are in the server's timezone (`/settings timezone`). Try `/auto-summary run` to see one now.",
        allowedMentions: { parse: [] },
      });
    }

    const { schedules, summariesOn } = await convex().query(api.autoSummaries.list, base);
    if (sub === "list") {
      if (schedules.length === 0) return reply("No scheduled summaries yet. Try `/auto-summary add`.");
      return reply(
        (summariesOn ? "" : "**AI summaries are off in this server**, so these won't post. Turn them on with `/settings summaries`.\n") +
          schedules.map(line).join("\n"),
      );
    }

    const id = interaction.options.getString("schedule", true);
    const schedule = schedules.find((s) => s._id === id);
    if (!schedule) throw new UserError("That schedule wasn't found. Pick one from the suggestions.");
    const scheduleId = schedule._id;
    switch (sub) {
      case "run":
        await convex().mutation(api.autoSummaries.runNow, { ...base, scheduleId });
        return reply(
          `On it. The summary of <#${schedule.channelId}> will post in ${schedule.postChannelIds.length ? schedule.postChannelIds.map((c) => `<#${c}>`).join(" ") : "that channel"} in a moment (unless there are fewer than ${schedule.minMessages} new messages).`,
        );
      case "pause":
      case "resume":
        await convex().mutation(api.autoSummaries.setEnabled, { ...base, scheduleId, enabled: sub === "resume" });
        return reply(`${sub === "pause" ? "Paused" : "Resumed"} ${label(schedule, interaction.guild).replace(/ \(paused\)$/, "")}.`);
      case "remove":
        await convex().mutation(api.autoSummaries.remove, { ...base, scheduleId });
        return reply(`Removed ${label(schedule, interaction.guild).replace(/ \(paused\)$/, "")}.`);
    }
  },
};
