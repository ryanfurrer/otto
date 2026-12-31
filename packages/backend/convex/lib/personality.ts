import { v, type Infer } from "convex/values";
import type { Doc } from "../_generated/dataModel";

export const vPersonality = v.union(v.literal("friendly"), v.literal("playful"), v.literal("savage"));
export type PersonalityPreset = Infer<typeof vPersonality>;

/** Each preset's name on the dashboard, gentlest first. */
export const PERSONALITIES = {
  friendly: "Friendly",
  playful: "Playful",
  savage: "Savage",
} satisfies Record<PersonalityPreset, string>;

export const DEFAULT_PERSONALITY: PersonalityPreset = "playful";

/** The longest description a server admin can write on top of the preset. */
export const MAX_PERSONALITY_NOTES = 300;

/** The presets that offer dark humor. */
export const allowsDarkHumor = (preset: PersonalityPreset) => preset === "savage";

export type Personality = { preset: PersonalityPreset; darkHumor: boolean; notes?: string };

export function personalityOf(guild: Pick<Doc<"guilds">, "personality" | "darkHumor" | "personalityNotes">): Personality {
  const preset = guild.personality ?? DEFAULT_PERSONALITY;
  return { preset, darkHumor: allowsDarkHumor(preset) && !!guild.darkHumor, notes: guild.personalityNotes };
}
