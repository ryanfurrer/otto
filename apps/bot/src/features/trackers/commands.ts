import {
  EmbedBuilder,
  InteractionContextType,
  MessageFlags,
  SlashCommandBuilder,
} from "discord.js";
import { api, botAuth, convex, secret } from "../../core/convex";
import { UserError } from "../../core/errors";
import type { SlashCommand } from "../../core/types";
import { autocompleteTracker } from "./shared";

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
        value: `**${counts.day}** today, **${counts.week}** this week, **${counts.month}** this month, **${counts.year}** this year, **${counts.all}** all-time`,
      });
    }
    await interaction.reply({ embeds: [embed] });
  },
};

const tracker: SlashCommand = {
  data: new SlashCommandBuilder()
    .setName("tracker")
    .setDescription("Manage reaction trackers (bot managers).")
    .setContexts(InteractionContextType.Guild)
    .addSubcommand((s) => s.setName("list").setDescription("List this server's trackers."))
    .addSubcommand((s) =>
      s
        .setName("create")
        .setDescription("Create a tracker counted by an emoji reaction.")
        .addStringOption((o) => o.setName("name").setDescription("e.g. Kudos").setRequired(true).setMaxLength(32))
        .addStringOption((o) => o.setName("emoji").setDescription("A unicode or server emoji").setRequired(true))
        .addBooleanOption((o) =>
          o.setName("restricted").setDescription("Only managers and chosen roles can use it (default: no)"),
        )
        .addBooleanOption((o) => o.setName("allow-self").setDescription("Count reactions to your own messages (default: no)")),
    )
    .addSubcommand((s) =>
      s
        .setName("edit")
        .setDescription("Change a tracker.")
        .addStringOption((o) => o.setName("tracker").setDescription("Which tracker").setRequired(true).setAutocomplete(true))
        .addStringOption((o) => o.setName("name").setDescription("New name").setMaxLength(32))
        .addStringOption((o) => o.setName("emoji").setDescription("New emoji"))
        .addBooleanOption((o) => o.setName("restricted").setDescription("Only managers and chosen roles can use it"))
        .addBooleanOption((o) => o.setName("allow-self").setDescription("Count reactions to your own messages"))
        .addBooleanOption((o) => o.setName("enabled").setDescription("Turn counting on or off")),
    )
    .addSubcommand((s) =>
      s
        .setName("role")
        .setDescription("Allow or disallow a role to use a restricted tracker.")
        .addStringOption((o) => o.setName("tracker").setDescription("Which tracker").setRequired(true).setAutocomplete(true))
        .addStringOption((o) =>
          o.setName("action").setDescription("Add or remove").setRequired(true).addChoices(
            { name: "add", value: "add" },
            { name: "remove", value: "remove" },
          ),
        )
        .addRoleOption((o) => o.setName("role").setDescription("The role").setRequired(true)),
    )
    .addSubcommand((s) =>
      s
        .setName("delete")
        .setDescription("Delete a tracker and all of its counts.")
        .addStringOption((o) => o.setName("tracker").setDescription("Which tracker").setRequired(true).setAutocomplete(true))
        .addBooleanOption((o) => o.setName("confirm").setDescription("Yes, delete all its counts").setRequired(true)),
    ),
  autocomplete: (interaction) => autocompleteTracker(interaction),
  async execute(interaction) {
    const sub = interaction.options.getSubcommand();
    const base = { guildId: interaction.guildId, bot: botAuth(interaction) };
    const reply = (content: string) => interaction.reply({ content, flags: MessageFlags.Ephemeral });

    const trackers = await convex().query(api.trackers.list, base);
    const find = () => {
      const key = interaction.options.getString("tracker", true);
      const found = trackers.find((t) => t.key === key);
      if (!found) throw new UserError(`No tracker called "${key}".`);
      return found;
    };
    const describe = (t: (typeof trackers)[number]) =>
      `${t.emojiDisplay} **${t.name}** (\`/${t.key}\`): ${t.enabled ? "on" : "**off**"}, ` +
      (t.access === "everyone"
        ? "anyone can react"
        : `managers${t.roleIds.length ? " + " + t.roleIds.map((r) => `<@&${r}>`).join(" ") : " only"}`) +
      (t.allowSelf ? ", self-reactions count" : "");

    switch (sub) {
      case "list":
        return reply(trackers.length ? trackers.map(describe).join("\n") : "No trackers yet. Try `/tracker create`.");
      case "create": {
        const created = await convex().mutation(api.trackers.create, {
          ...base,
          name: interaction.options.getString("name", true),
          emoji: interaction.options.getString("emoji", true),
          access: interaction.options.getBoolean("restricted") ? "roles" : "everyone",
          allowSelf: interaction.options.getBoolean("allow-self") ?? false,
        });
        return reply(`Created ${describe(created)}`);
      }
      case "edit": {
        const restricted = interaction.options.getBoolean("restricted");
        const updated = await convex().mutation(api.trackers.update, {
          ...base,
          trackerId: find()._id,
          name: interaction.options.getString("name") ?? undefined,
          emoji: interaction.options.getString("emoji") ?? undefined,
          access: restricted === null ? undefined : restricted ? "roles" : "everyone",
          allowSelf: interaction.options.getBoolean("allow-self") ?? undefined,
          enabled: interaction.options.getBoolean("enabled") ?? undefined,
        });
        return reply(`Updated ${describe(updated)}`);
      }
      case "role": {
        const t = find();
        const role = interaction.options.getRole("role", true);
        const roleIds =
          interaction.options.getString("action", true) === "add"
            ? [...t.roleIds, role.id]
            : t.roleIds.filter((r) => r !== role.id);
        const updated = await convex().mutation(api.trackers.update, {
          ...base,
          trackerId: t._id,
          roleIds,
          // Adding a role only makes sense on a restricted tracker.
          access: roleIds.length > 0 ? "roles" : undefined,
        });
        return interaction.reply({
          content: `Updated ${describe(updated)}`,
          flags: MessageFlags.Ephemeral,
          allowedMentions: { parse: [] },
        });
      }
      case "delete": {
        if (!interaction.options.getBoolean("confirm", true)) return reply("Not deleted.");
        const t = find();
        await convex().mutation(api.trackers.remove, { ...base, trackerId: t._id });
        return reply(`Deleted ${t.emojiDisplay} **${t.name}** and its counts.`);
      }
    }
  },
};

export const trackerCommands = [stats, tracker];
