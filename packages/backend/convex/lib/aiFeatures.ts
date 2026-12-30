import type { Doc } from "../_generated/dataModel";

/** Each AI feature a server can turn off by itself, with its name in the audit log. */
export const AI_PARTS = {
  summaries: "AI summaries",
  aiAnswers: "AI answers",
  aiAnswersUseReplies: "AI answers use saved replies",
  ratingReactions: "rating buttons",
  feedbackWriteUps: "feedback write-ups",
} as const;

export type AiPart = keyof typeof AI_PARTS;
export const AI_PART_KEYS = Object.keys(AI_PARTS) as AiPart[];

/** The guild fields behind the AI settings. Features read `aiSettings`, never these. */
export type StoredAi = Partial<Pick<Doc<"guilds">, "aiFeatures" | AiPart>>;
export type AiSettings = Record<"aiFeatures" | AiPart, boolean>;

const parts = (value: (part: AiPart) => boolean) =>
  Object.fromEntries(AI_PART_KEYS.map((part) => [part, value(part)])) as Record<AiPart, boolean>;

/**
 * What a server picked, kept while the main switch is off so turning it back on brings it back.
 *
 * Servers from before the main switch have no `aiFeatures`. The ones using AI answers or summaries count
 * as having turned everything on, and the rest haven't chosen.
 */
export function aiChoices(guild: StoredAi): AiSettings {
  if (guild.aiFeatures === undefined) {
    return { aiFeatures: !!(guild.aiAnswers || guild.summaries), ...parts(() => true) };
  }
  return { aiFeatures: guild.aiFeatures, ...parts((part) => guild[part] ?? true) };
}

/** What's on in a server right now. Everything is off while the main switch is. */
export function aiSettings(guild: StoredAi | null): AiSettings {
  const choices = aiChoices(guild ?? {});
  return {
    ...choices,
    ...parts((part) => choices.aiFeatures && choices[part]),
    aiAnswersUseReplies: choices.aiFeatures && choices.aiAnswers && choices.aiAnswersUseReplies,
  };
}

/** Whether nobody has turned AI features on or off here yet. */
export const aiUndecided = (guild: StoredAi) => guild.aiFeatures === undefined && !aiChoices(guild).aiFeatures;
