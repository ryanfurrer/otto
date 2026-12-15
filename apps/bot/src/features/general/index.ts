import {
  Events,
  InteractionContextType,
  MessageFlags,
  SlashCommandBuilder,
  type Guild,
} from "discord.js";
import { api, convex, secret } from "../../core/convex";
import { env } from "../../core/env";
import { on, type Feature } from "../../core/types";

function guildInfo(guild: Guild) {
  return {
    guildId: guild.id,
    name: guild.name,
    iconUrl: guild.iconURL({ size: 128 }) ?? undefined,
  };
}

/** Core lifecycle (keeping Convex in sync with the servers the bot is in) and utility commands. */
export const general: Feature = {
  name: "general",
  commands: [
    {
      data: new SlashCommandBuilder()
        .setName("ping")
        .setDescription("Check that the bot is alive.")
        .setContexts(InteractionContextType.Guild),
      async execute(interaction) {
        await interaction.reply({
          content: `Pong! ${Math.round(interaction.client.ws.ping)}ms`,
          flags: MessageFlags.Ephemeral,
        });
      },
    },
    {
      data: new SlashCommandBuilder()
        .setName("dashboard")
        .setDescription("Get the links to this server's dashboard and public leaderboard.")
        .setContexts(InteractionContextType.Guild),
      async execute(interaction) {
        await interaction.reply({
          content: [
            `**Dashboard** (managers): ${env.dashboardUrl}/g/${interaction.guildId}`,
            `**Leaderboard** (everyone): ${env.dashboardUrl}/leaderboard/${interaction.guildId}`,
          ].join("\n"),
          flags: MessageFlags.Ephemeral,
        });
      },
    },
  ],
  events: [
    on(
      Events.ClientReady,
      async (client) => {
        console.log(`Logged in as ${client.user.tag} in ${client.guilds.cache.size} server(s).`);
        await convex().mutation(api.guilds.syncAllFromBot, {
          secret: secret(),
          guilds: client.guilds.cache.map(guildInfo),
        });
      },
      true,
    ),
    on(Events.GuildCreate, async (guild) => {
      const { created } = await convex().mutation(api.guilds.syncFromBot, {
        secret: secret(),
        guild: guildInfo(guild),
      });
      console.log(`${created ? "Joined" : "Rejoined"} ${guild.name} (${guild.id})`);
    }),
    on(Events.GuildUpdate, async (_old, guild) => {
      await convex().mutation(api.guilds.syncFromBot, { secret: secret(), guild: guildInfo(guild) });
    }),
    on(Events.GuildDelete, async (guild) => {
      if (!guild.available) return; // Outage, not a removal.
      await convex().mutation(api.guilds.leaveFromBot, { secret: secret(), guildId: guild.id });
      console.log(`Removed from ${guild.name} (${guild.id})`);
    }),
  ],
};
