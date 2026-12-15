import { Client, GatewayIntentBits, Partials } from "discord.js";
import { env } from "./core/env";
import { registerFeatures } from "./core/registry";
import { features } from "./features";

const client = new Client({
  // No privileged intents needed: reactions and slash commands only.
  intents: [GatewayIntentBits.Guilds, GatewayIntentBits.GuildMessageReactions],
  // Reactions on messages sent before the bot started arrive as partials.
  partials: [Partials.Message, Partials.Channel, Partials.Reaction, Partials.User],
});

registerFeatures(client, features);

process.on("unhandledRejection", (error) => console.error("Unhandled rejection", error));

await client.login(env.discordToken);
