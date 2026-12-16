import { defineApp } from "convex/server";
import { v } from "convex/values";
import auth from "@convex-dev/auth/convex.config";
import authDiscord from "@convex-dev/auth/components/discord/convex.config";

const app = defineApp({
  env: {
    /** Where the dashboard is served. Defaults to http://localhost:3000. */
    SITE_URL: v.optional(v.string()),
    /** Shared secret the bot process sends with every call. */
    BOT_SECRET: v.optional(v.string()),
    /** Bot token, used for Discord REST calls (alerts, permission checks). */
    DISCORD_BOT_TOKEN: v.optional(v.string()),
    /** The Discord application's OAuth2 client id and secret (dashboard login). */
    AUTH_DISCORD_CLIENT_ID: v.string(),
    AUTH_DISCORD_CLIENT_SECRET: v.string(),
    /** Optional: only needed once you turn on Twitch alerts. */
    TWITCH_CLIENT_ID: v.optional(v.string()),
    TWITCH_CLIENT_SECRET: v.optional(v.string()),
    TWITCH_EVENTSUB_SECRET: v.optional(v.string()),
    /** Optional: only needed once you turn on YouTube alerts. */
    YOUTUBE_API_KEY: v.optional(v.string()),
    /** Random string (under 200 bytes) that signs YouTube push notifications. */
    YOUTUBE_WEBSUB_SECRET: v.optional(v.string()),
    /** Optional: only needed once you turn on AI summaries. */
    ANTHROPIC_API_KEY: v.optional(v.string()),
    /**
     * Optional: where members' feedback goes. A Linear personal API key and the
     * id of the team to file issues in. Until both are set, feedback waits in Convex.
     * LINEAR_PROJECT_ID (also optional) puts the issues in one of that team's projects.
     * LINEAR_EXTRA_LABEL (also optional) is a label name added to every issue, like
     * "Test" on the dev deployment.
     */
    LINEAR_API_KEY: v.optional(v.string()),
    LINEAR_TEAM_ID: v.optional(v.string()),
    LINEAR_PROJECT_ID: v.optional(v.string()),
    LINEAR_EXTRA_LABEL: v.optional(v.string()),
  },
});

app.use(auth);
app.use(authDiscord, {
  httpPrefix: "/oauth/discord",
  env: {
    CLIENT_ID: app.env.AUTH_DISCORD_CLIENT_ID,
    CLIENT_SECRET: app.env.AUTH_DISCORD_CLIENT_SECRET,
  },
});

export default app;
