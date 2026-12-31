import { answerQuestion, banter } from "../../convex/lib/claude";
import { AI_CHOICE_DEFAULTS, costOf, type AiModel } from "../../convex/lib/aiCost";
import { atOnce } from "./atOnce";
import type { Personality } from "../../convex/lib/personality";

export type Said = { name: string; text: string };

type UsedTokens = {
  model: AiModel;
  inputTokens: number;
  outputTokens: number;
  cacheReadTokens?: number;
  cacheWriteTokens?: number;
};
type Caller = Parameters<typeof banter>[1];

const spent = { cost: 0 };
export const costSoFar = () => spent.cost;

/** Stands in for Convex: the default model, and the cost of each call added up. */
const caller = {
  ctx: {
    runQuery: async () => AI_CHOICE_DEFAULTS.aiAnswer,
    runMutation: async (_: unknown, call: UsedTokens) => {
      spent.cost += costOf(call.model, {
        input: call.inputTokens,
        output: call.outputTokens,
        cacheRead: call.cacheReadTokens ?? 0,
        cacheWrite: call.cacheWriteTokens ?? 0,
      });
    },
  },
  feature: "aiAnswer",
  guildId: "eval",
} as unknown as Caller;

const SETUP = [
  "Tracker 🙌 Kudos: counts 🙌 reactions. Leaderboard: /kudos.",
  "Tracker 👏 Self-Five: counts 👏 reactions. Leaderboard: /self-five.",
  "Tracker 🏆 Biggest Winner: counts 🏆 reactions. Leaderboard: /biggest-winner.",
  "AI summaries are on: /summarize.",
];

const ottos = (lines: Said[]) => lines.filter((line) => line.name === "Otto").map((line) => line.text);

/** What Otto says back, by the same route as `replies.answer`: a comeback first, then an answer if they want one. */
export async function ottoSays({
  personality,
  asker,
  text,
  before,
  replyingTo,
}: {
  personality: Personality;
  asker: string;
  text: string;
  before: Said[];
  /** Otto's own line they replied to. */
  replyingTo?: string;
}) {
  const read = before.slice(-10);
  const chat = {
    server: "Test server",
    channel: "general",
    personality,
    asker,
    recent: read.map((line) => `${line.name}${line.name === "Otto" ? " (you)" : ""}: ${line.text}`),
    said: ottos(read),
    saidBefore: ottos(before.slice(0, -10)),
  };
  const comeback = replyingTo && (await atOnce(() => banter({ ...chat, message: text, joke: replyingTo }, caller)));
  if (comeback) return comeback;
  const answer = await atOnce(() =>
    answerQuestion(
      { ...chat, question: text, replyingTo: replyingTo && `Otto (you): ${replyingTo}`, facts: [], setup: SETUP },
      caller,
    ),
  );
  return answer.text;
}
