/** Alert text shared by the backend, bot and dashboard. No server imports: safe anywhere. */

export type Platform = "twitch" | "youtube";

export const PLATFORM_NAMES: Record<Platform, string> = { twitch: "Twitch", youtube: "YouTube" };

export const DEFAULT_TEMPLATES: Record<Platform, string> = {
  twitch: "**{streamer}** is live on Twitch! {url}",
  youtube: "**{streamer}** is live on YouTube! {url}",
};

export const STREAM_TEMPLATE_MAX = 500;

export type AlertVars = { streamer: string; title: string; game: string; url: string };

export function renderTemplate(template: string, vars: AlertVars) {
  return template.replace(/\{(streamer|title|game|url)\}/g, (_, key: keyof AlertVars) => vars[key]);
}
