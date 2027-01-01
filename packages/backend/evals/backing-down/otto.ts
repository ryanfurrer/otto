import { adaptReply, answerQuestion, banter } from "../../convex/lib/claude";
import { AI_CHOICE_DEFAULTS, costOf, type AiModel } from "../../convex/lib/aiCost";
import { linksAsNotes } from "../../convex/lib/links";
import { lineText } from "../../convex/replies";
import { atOnce } from "./atOnce";
import type { Personality } from "../../convex/lib/personality";

export type Said = { name: string; text: string; replyTo?: Said };

type UsedTokens = {
  model: AiModel;
  inputTokens: number;
  outputTokens: number;
  cacheReadTokens?: number;
  cacheWriteTokens?: number;
};
type Caller = Parameters<typeof answerQuestion>[1];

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

const isOttos = ({ name }: Said) => name === "Otto";
const ottos = (lines: Said[]) => lines.filter(isOttos).map((line) => line.text);

type Moment = { personality: Personality; asker: string; text: string; before: Said[] };

/** The chat as `replies.ts` hands it to Claude. */
function chatOf({ personality, asker, before }: Omit<Moment, "text">) {
  const read = before.slice(-10);
  return {
    server: "Test server",
    channel: "general",
    personality,
    asker,
    recent: read.map(({ replyTo, ...line }) =>
      lineText({
        name: line.name,
        text: linksAsNotes(line.text),
        own: isOttos(line),
        ...(replyTo && { replyTo: { name: replyTo.name, text: linksAsNotes(replyTo.text), own: isOttos(replyTo) } }),
      }),
    ),
    said: ottos(read),
    saidBefore: ottos(before.slice(0, -10)),
  };
}

/** What Otto posts when a phrase sets off a reply AI adapts, or null when it stays quiet. */
export async function ottoJoinsIn({ text, variants, ...moment }: Moment & { variants: string[] }) {
  return await atOnce(() => adaptReply({ ...chatOf(moment), message: linksAsNotes(text), variants }, caller));
}

/** What Otto says back, by the same route as `replies.answer`: a comeback first, then an answer if they want one. */
export async function ottoSays({
  text,
  replyingTo,
  ...moment
}: Moment & {
  /** Otto's own line they replied to. */
  replyingTo?: string;
}) {
  const chat = chatOf(moment);
  const message = linksAsNotes(text);
  const comeback = replyingTo && (await atOnce(() => banter({ ...chat, message, joke: replyingTo }, caller)));
  if (comeback) return comeback;
  const answer = await atOnce(() =>
    answerQuestion(
      { ...chat, question: message, replyingTo: replyingTo && `Otto (you): ${replyingTo}`, facts: [], setup: SETUP },
      caller,
    ),
  );
  return answer.text;
}
