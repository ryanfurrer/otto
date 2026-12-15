import type { AutocompleteInteraction } from "discord.js";
import { api, convex, secret } from "../../core/convex";

export const PERIOD_CHOICES = [
  { name: "All-time", value: "all" },
  { name: "Today", value: "day" },
  { name: "This week", value: "week" },
  { name: "This month", value: "month" },
  { name: "This year", value: "year" },
] as const;

export type PeriodValue = (typeof PERIOD_CHOICES)[number]["value"];

/** A tracker's name led by its emoji, for command descriptions and autocomplete (custom emoji can't render there). */
export function trackerLabel(t: { name: string; emojiDisplay: string }) {
  return t.emojiDisplay.startsWith("<") ? t.name : `${t.emojiDisplay} ${t.name}`;
}

export async function listTrackers(guildId: string) {
  return await convex().query(api.trackers.listForBot, { secret: secret(), guildId });
}

/** Autocomplete a tracker option by name or key. Values are tracker keys. */
export async function autocompleteTracker(
  interaction: AutocompleteInteraction<"cached">,
  { enabledOnly = false } = {},
) {
  const typed = interaction.options.getFocused().toLowerCase();
  const trackers = await listTrackers(interaction.guildId);
  await interaction.respond(
    trackers
      .filter((t) => !enabledOnly || t.enabled)
      .filter((t) => t.name.toLowerCase().includes(typed) || t.key.includes(typed))
      .slice(0, 25)
      .map((t) => ({
        // Autocomplete can't render custom emoji, so show those by name only.
        name: `${trackerLabel(t)}${t.enabled ? "" : " (disabled)"}`,
        value: t.key,
      })),
  );
}

export function medal(rank: number) {
  return rank === 1 ? "🥇" : rank === 2 ? "🥈" : rank === 3 ? "🥉" : `**${rank}.**`;
}
