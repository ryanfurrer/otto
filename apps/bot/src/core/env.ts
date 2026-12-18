function required(name: string): string {
  const value = process.env[name];
  if (!value) throw new Error(`Missing ${name} in apps/bot/.env (see .env.example).`);
  return value;
}

export const env = {
  get discordToken() {
    return required("DISCORD_TOKEN");
  },
  get discordClientId() {
    return required("DISCORD_CLIENT_ID");
  },
  /** Test server for `devOnly` commands. */
  get devGuildId() {
    return process.env.DEV_GUILD_ID || undefined;
  },
  get convexUrl() {
    return required("CONVEX_URL");
  },
  get botSecret() {
    return required("BOT_SECRET");
  },
  get dashboardUrl() {
    return (process.env.DASHBOARD_URL || "http://localhost:3000").replace(/\/$/, "");
  },
  /** PostHog's project token, for bot analytics. Analytics is off without it. */
  get posthogProjectToken() {
    return process.env.POSTHOG_PROJECT_TOKEN || undefined;
  },
  /** PostHog's ingest host. US cloud unless set. */
  get posthogHost() {
    return (process.env.POSTHOG_HOST || "https://us.i.posthog.com").replace(/\/$/, "");
  },
};
