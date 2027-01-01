/**
 * What Otto's Claude API calls cost, and which model and effort staff can pick
 * for each feature. Nothing here touches the database or the network.
 */
import { v, type Infer } from "convex/values";

export const AI_MODELS = ["claude-haiku-5-5", "claude-sonnet-5-5", "claude-opus-5-5"] as const;
export const AI_EFFORTS = ["low", "medium", "high"] as const;

export const vAiModel = v.union(...AI_MODELS.map((m) => v.literal(m)));
export const vAiEffort = v.union(...AI_EFFORTS.map((e) => v.literal(e)));
export type AiModel = (typeof AI_MODELS)[number];
export type AiEffort = (typeof AI_EFFORTS)[number];

export const vAiChoice = v.object({ model: vAiModel, effort: vAiEffort });
export type AiChoice = Infer<typeof vAiChoice>;

/** Every feature that calls Claude, as kept in `aiCalls` and `aiSpendMonthly`. */
export const AI_FEATURES = {
  summary: "AI summaries",
  scheduledSummary: "Scheduled summaries",
  aiSuggestion: "AI suggestions",
  askOtto: "Ask Otto",
  aiAnswer: "AI answers",
  chatReply: "Any-message replies",
  feedbackWriteUp: "Feedback write-ups",
  answerReview: "Not useful answer reviews",
} as const;
export type AiFeature = keyof typeof AI_FEATURES;
export const vAiFeature = v.union(...(Object.keys(AI_FEATURES) as AiFeature[]).map((f) => v.literal(f)));

/** The features staff pick a model and effort for, with what they use until then. */
export const AI_CHOICE_DEFAULTS = {
  feedbackWriteUp: { model: "claude-haiku-5-5", effort: "low" },
  aiAnswer: { model: "claude-haiku-5-5", effort: "low" },
} as const satisfies Record<string, AiChoice>;
/** The least effort for an AI answer about a GIF. At low, Otto got what happens in one wrong about twice as often. */
export const GIF_ANSWER_EFFORT = "medium" satisfies AiEffort;
export type AiChoiceFeature = keyof typeof AI_CHOICE_DEFAULTS;

/** US dollars per million tokens. */
export const PRICES: Record<AiModel, { input: number; output: number }> = {
  "claude-opus-5-5": { input: 4, output: 20 },
  "claude-sonnet-5-5": { input: 2, output: 10 },
  "claude-haiku-5-5": { input: 0.1, output: 0.5 },
};
/** Cache reads cost 10% of the input price, cache writes 125%. */
const CACHE_READ = 0.1;
const CACHE_WRITE = 1.25;

export type AiTokens = { input: number; output: number; cacheRead: number; cacheWrite: number };

/** What one call cost in US dollars. A model with no price is counted at Opus prices, to be safe. */
export function costOf(model: string, tokens: AiTokens) {
  const price = PRICES[model as AiModel] ?? PRICES["claude-opus-5-5"];
  return (
    (tokens.input * price.input +
      tokens.cacheRead * price.input * CACHE_READ +
      tokens.cacheWrite * price.input * CACHE_WRITE +
      tokens.output * price.output) /
    1_000_000
  );
}

/** The budget alert goes out the first time a month's spend reaches this share of it. */
export const BUDGET_ALERT_SHARE = 0.7;

/** The calendar month of `at` in America/Chicago, as YYYY-MM. */
export function spendMonth(at = Date.now()) {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone: "America/Chicago",
    year: "numeric",
    month: "2-digit",
  }).formatToParts(new Date(at));
  const get = (type: string) => parts.find((p) => p.type === type)?.value;
  return `${get("year")}-${get("month")}`;
}

export function formatUsd(usd: number) {
  return new Intl.NumberFormat("en-US", {
    style: "currency",
    currency: "USD",
    minimumFractionDigits: 2,
    maximumFractionDigits: usd > 0 && usd < 1 ? 4 : 2,
  }).format(usd);
}
