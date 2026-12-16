import { Events, MessageFlags, type Client } from "discord.js";
import { CommandRegistry } from "./commands";
import { errorMessage, recordUse } from "./convex";
import { registerMentions } from "./mentions";
import type { Feature } from "./types";

/** Wire every feature's events, register commands, and route interactions to them. */
export function registerFeatures(client: Client, features: Feature[]) {
  const commands = new CommandRegistry(features);

  for (const feature of features) {
    for (const handler of feature.events ?? []) {
      const wrapped = async (...args: unknown[]) => {
        try {
          await handler.handle(...(args as never[]));
        } catch (error) {
          console.error(`[${feature.name}] ${String(handler.event)} handler failed`, error);
        }
      };
      if (handler.once) client.once(handler.event, wrapped);
      else client.on(handler.event, wrapped);
    }
  }

  registerMentions(client, features);

  client.once(Events.ClientReady, async (ready) => {
    try {
      await commands.start(ready);
    } catch (error) {
      console.error("Registering commands failed", error);
    }
  });
  client.on(Events.GuildCreate, (guild) => {
    if (client.isReady()) commands.schedule(client, guild.id);
  });

  client.on(Events.InteractionCreate, async (interaction) => {
    if (!interaction.inCachedGuild()) return;

    if (interaction.isAutocomplete()) {
      const command = commands.resolve(interaction.guildId, interaction.commandName);
      try {
        await command?.autocomplete?.(interaction);
      } catch (error) {
        console.error(`Autocomplete for /${interaction.commandName} failed`, error);
        if (!interaction.responded) await interaction.respond([]).catch(() => {});
      }
      return;
    }

    let run: (() => Promise<unknown>) | undefined;
    if (interaction.isChatInputCommand()) {
      const command = commands.resolve(interaction.guildId, interaction.commandName);
      if (command) {
        run = () => command.execute(interaction);
        // Tracker commands are named by each server, so they're counted together.
        const sub = interaction.options.getSubcommand(false);
        const name = commands.static.has(interaction.commandName)
          ? `/${interaction.commandName}${sub ? ` ${sub}` : ""}`
          : "tracker";
        recordUse(`command:${name}`);
      }
    } else if (interaction.isMessageContextMenuCommand()) {
      const menu = commands.messageMenus.get(interaction.commandName);
      if (menu) {
        run = () => menu.execute(interaction);
        recordUse(`app:${interaction.commandName}`);
      }
    }
    if (!run) return;
    try {
      await run();
    } catch (error) {
      const content = errorMessage(error);
      if (interaction.deferred || interaction.replied) {
        await interaction.editReply({ content, embeds: [], components: [] }).catch(() => {});
      } else {
        await interaction.reply({ content, flags: MessageFlags.Ephemeral }).catch(() => {});
      }
    }
  });

  return commands;
}
