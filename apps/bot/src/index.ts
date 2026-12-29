import { Client, GatewayIntentBits, Partials } from "discord.js";
import { analyticsEnabled, shutdownAnalytics } from "./core/analytics";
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
    // Member replies: the dashboard's member search, and keeping saved member names
    // current when people change them. Also privileged: turn on Server Members Intent
    // in the same place, for every bot that runs this code, or login fails.
    GatewayIntentBits.GuildMembers,
  ],
  // Reactions on messages sent before the bot started arrive as partials.
  partials: [Partials.Message, Partials.Channel, Partials.Reaction, Partials.User],
});

registerFeatures(client, features);

process.on("unhandledRejection", (error) => console.error("Unhandled rejection", error));

// Bot analytics batches events, so send what's queued before stopping. Only
// while it's on: otherwise the default (exit right away) stays.
if (analyticsEnabled()) {
  for (const signal of ["SIGINT", "SIGTERM"] as const) {
    process.once(signal, () => {
      void shutdownAnalytics().finally(() => process.exit(0));
    });
  }
}

await client.login(env.discordToken);
