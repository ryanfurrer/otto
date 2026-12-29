import { InteractionContextType, MessageFlags, PermissionFlagsBits, SlashCommandBuilder } from "discord.js";
import { api, botAuth, convex } from "../../core/convex";
import { env } from "../../core/env";
import type { Feature, SlashCommand } from "../../core/types";

const TIMEZONES = Intl.supportedValuesOf("timeZone");

type Visibility = "public" | "members" | "managers";
const VISIBILITY_LABELS: Record<Visibility, string> = {
  public: "public, anyone with the link",
  members: "members only, after signing in with Discord",
  managers: "bot managers only",
};

/**
 * The manager commands are hidden from members without Manage Server. Discord doesn't know about
 * Otto's manager roles, so a server admin has to allow those roles on the commands themselves.
 */
function managerCommandsTip(role: string, botName: string) {
  return (
    `-# Discord only shows /tracker, /streams, /settings and /auto-summary to members with Manage Server. ` +
    `To show them to ${role} too, open Server Settings, then Integrations, then ${botName}, and add the role to each of those commands.`
  );
}

const settings: SlashCommand = {
  data: new SlashCommandBuilder()
    .setName("settings")
    .setDescription("Server settings for the bot (bot managers).")
    .setContexts(InteractionContextType.Guild)
    .setDefaultMemberPermissions(PermissionFlagsBits.ManageGuild)
    .addSubcommand((s) => s.setName("view").setDescription("Show the current settings."))
    .addSubcommand((s) =>
      s
        .setName("timezone")
        .setDescription("Set the timezone for leaderboard periods and scheduled summaries.")
        .addStringOption((o) =>
          o.setName("timezone").setDescription("e.g. America/Chicago").setRequired(true).setAutocomplete(true),
        ),
    )
    .addSubcommand((s) =>
      s
        .setName("week-start")
        .setDescription("Which day weekly leaderboards start on.")
        .addStringOption((o) =>
          o.setName("day").setDescription("First day of the week").setRequired(true).addChoices(
            { name: "Monday", value: "monday" },
            { name: "Sunday", value: "sunday" },
          ),
        ),
    )
    .addSubcommand((s) =>
      s
        .setName("leaderboard")
        .setDescription("Who can open this server's leaderboard on the web.")
        .addStringOption((o) =>
          o.setName("visibility").setDescription("Who can see it").setRequired(true).addChoices(
            { name: "Public: anyone with the link", value: "public" },
            { name: "Members only: sign in with Discord", value: "members" },
            { name: "Bot managers only", value: "managers" },
          ),
        ),
    )
    .addSubcommand((s) =>
      s
        .setName("summaries")
        .setDescription("Turn AI summaries on or off, scheduled ones too. Message text is sent to Anthropic's Claude.")
        .addBooleanOption((o) => o.setName("enabled").setDescription("Turn it on or off").setRequired(true)),
    )
    .addSubcommand((s) =>
      s
        .setName("personal-actions")
        .setDescription("Turn the 🔖 reaction that saves a message to a member's saved board on or off.")
        .addBooleanOption((o) => o.setName("enabled").setDescription("Turn it on or off").setRequired(true)),
    )
    .addSubcommand((s) =>
      s
        .setName("manager-role")
        .setDescription("Let a role manage the bot (Manage Server only).")
        .addStringOption((o) =>
          o.setName("action").setDescription("Add or remove").setRequired(true).addChoices(
            { name: "add", value: "add" },
            { name: "remove", value: "remove" },
          ),
        )
        .addRoleOption((o) => o.setName("role").setDescription("The role").setRequired(true)),
    ),

  async autocomplete(interaction) {
    const typed = interaction.options.getFocused().toLowerCase();
    await interaction.respond(
      TIMEZONES.filter((tz) => tz.toLowerCase().includes(typed))
        .slice(0, 25)
        .map((tz) => ({ name: tz, value: tz })),
    );
  },

  async execute(interaction) {
    const base = { guildId: interaction.guildId, bot: botAuth(interaction) };
    const sub = interaction.options.getSubcommand();
    const reply = (content: string) =>
      interaction.reply({ content, flags: MessageFlags.Ephemeral, allowedMentions: { parse: [] } });

    let addedRoleId: string | undefined;
    let managerRoleChange = "";
    if (sub !== "view") {
      let changes: {
        timezone?: string;
        weekStart?: "monday" | "sunday";
        leaderboardVisibility?: Visibility;
        managerRoleIds?: string[];
        summaries?: boolean;
        personalActions?: boolean;
      } = {};
      if (sub === "timezone") changes = { timezone: interaction.options.getString("timezone", true) };
      if (sub === "week-start") changes = { weekStart: interaction.options.getString("day", true) as "monday" | "sunday" };
      if (sub === "leaderboard") {
        changes = { leaderboardVisibility: interaction.options.getString("visibility", true) as Visibility };
      }
      if (sub === "summaries") changes = { summaries: interaction.options.getBoolean("enabled", true) };
      if (sub === "personal-actions") changes = { personalActions: interaction.options.getBoolean("enabled", true) };
      if (sub === "manager-role") {
        const current = await convex().query(api.guilds.getSettings, base);
        const role = interaction.options.getRole("role", true);
        const adding = interaction.options.getString("action", true) === "add";
        if (adding) addedRoleId = role.id;
        managerRoleChange = adding ? `Added <@&${role.id}> as a manager role` : `Removed <@&${role.id}> from the manager roles`;
        changes = {
          managerRoleIds:
            adding
              ? [...current.managerRoleIds, role.id]
              : current.managerRoleIds.filter((r) => r !== role.id),
        };
      }
      await convex().mutation(api.guilds.updateSettings, { ...base, ...changes });
    }

    const s = await convex().query(api.guilds.getSettings, base);
    const changed: Record<string, string> = {
      timezone: `Timezone set to ${s.timezone}`,
      "week-start": `Weeks now start on ${s.weekStart === "monday" ? "Monday" : "Sunday"}`,
      leaderboard: `Leaderboard set to ${VISIBILITY_LABELS[s.leaderboardVisibility]}`,
      summaries: `AI summaries are ${s.summaries ? "on" : "off"}`,
      "personal-actions": `Personal actions are ${s.personalActions ? "on" : "off"}`,
      "manager-role": managerRoleChange,
    };
    return reply(
      [
        sub === "view" ? "**Settings**" : `**${changed[sub]}.** Current settings:`,
        `Timezone: \`${s.timezone}\``,
        `Weeks start on: ${s.weekStart === "monday" ? "Monday" : "Sunday"}`,
        `Leaderboard: ${VISIBILITY_LABELS[s.leaderboardVisibility]} (Server Hub: ${env.dashboardUrl}/hub/${s.guildId})`,
        `AI summaries: ${s.summaries ? "on (message text is sent to Anthropic's Claude to summarize, never stored)" : "off"}`,
        `Personal actions: ${s.personalActions ? "on (members react 🔖 to save a message to their saved board)" : "off"}`,
        `Manager roles: ${s.managerRoleIds.length ? s.managerRoleIds.map((r) => `<@&${r}>`).join(" ") : "none (owner, Administrator and Manage Server always can)"}`,
        `Dashboard: ${env.dashboardUrl}/g/${s.guildId}`,
        ...(addedRoleId ? ["", managerCommandsTip(`<@&${addedRoleId}>`, interaction.client.user.username)] : []),
      ].join("\n"),
    );
  },
};

export const serverSettings: Feature = {
  name: "settings",
  commands: [settings],
};
