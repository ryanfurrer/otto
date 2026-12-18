import { Client, GatewayIntentBits, Partials } from "discord.js";
import { env } from "./core/env";
import { registerFeatures } from "./core/registry";
import { features } from "./features";

const client = new Client({
  intents: [
    GatewayIntentBits.Guilds,
    GatewayIntentBits.GuildMessageReactions,
    // Phrase trackers read messages. MessageContent is privileged: turn it on in
    // the Developer Portal (Bot > Privileged Gateway Intents) or login fails.
    GatewayIntentBits.GuildMessages,
    GatewayIntentBits.MessageContent,
    // Soundboard trackers: who's in which voice channel, and sounds played in
    // Otto's own voice channel. Not privileged, so no Developer Portal change.
    GatewayIntentBits.GuildVoiceStates,
  ],
  // Reactions on messages sent before the bot started arrive as partials.
  partials: [Partials.Message, Partials.Channel, Partials.Reaction, Partials.User],
});

registerFeatures(client, features);

process.on("unhandledRejection", (error) => console.error("Unhandled rejection", error));

await client.login(env.discordToken);
