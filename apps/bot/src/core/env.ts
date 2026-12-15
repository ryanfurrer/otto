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
};
