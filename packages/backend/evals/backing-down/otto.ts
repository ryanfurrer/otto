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
    runQuery: async () => ({ ...AI_CHOICE_DEFAULTS.aiAnswer, ...(process.env.EFFORT && { effort: process.env.EFFORT }) }),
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

const readAs = ({ replyTo, ...line }: Said) =>
  lineText({
    name: line.name,
    text: linksAsNotes(line.text),
    own: isOttos(line),
    ...(replyTo && { replyTo: { name: replyTo.name, text: linksAsNotes(replyTo.text), own: isOttos(replyTo) } }),
  });

/** The chat as `replies.ts` hands it to Claude. */
function chatOf({ personality, asker, before }: Omit<Moment, "text">) {
  const read = before.slice(-10);
  return {
    server: "Test server",
    channel: "general",
    personality,
    asker,
    recent: read.map(readAs),
    said: ottos(read),
    saidBefore: ottos(before.slice(0, -10)),
  };
}

/** What Otto posts when a phrase sets off a reply AI adapts, or null when it stays quiet. */
export async function ottoJoinsIn({ text, variants, ...moment }: Moment & { variants: string[] }) {
  return await atOnce(() => adaptReply({ ...chatOf(moment), message: linksAsNotes(text), variants }, caller));
}

type Asked = Moment & {
  /** Otto's own joke they replied to. */
  replyingTo?: string;
  /** Any other message they replied to. */
  answering?: Said;
};

/** What Otto says back, by the same route as `replies.answer`: a comeback first, then an answer if they want one. The bot labels it by `chatting`, and the label decides the route of the next reply to it. */
export async function ottoAnswers({ text, replyingTo, answering, ...moment }: Asked): Promise<{ text: string; chatting: boolean }> {
  const chat = chatOf(moment);
  const message = linksAsNotes(text);
  const comeback = replyingTo && (await atOnce(() => banter({ ...chat, message, joke: replyingTo }, caller)));
  if (comeback) return { text: comeback, chatting: true };
  return await atOnce(() =>
    answerQuestion(
      { ...chat, question: message, replyingTo: answering ? readAs(answering) : replyingTo && `Otto (you): ${replyingTo}`, facts: [], setup: SETUP },
      caller,
    ),
  );
}

export const ottoSays = async (asked: Asked) => (await ottoAnswers(asked)).text;

export async function ottoChats({ personality, who, before, says }: { personality: Personality; who: string; before: Said[]; says: string[] }) {
  const chat = [...before];
  let last: { line: Said; chatting: boolean } | undefined;
  for (const text of says) {
    const asked = { personality, asker: who, text, before: chat };
    const { text: reply, chatting } = await ottoAnswers({ ...asked, ...(last && (last.chatting ? { replyingTo: last.line.text } : { answering: last.line })) });
    const message: Said = { name: who, text, ...(last && { replyTo: last.line }) };
    const line: Said = { name: "Otto", text: reply, replyTo: message };
    chat.push(message, line);
    last = { line, chatting };
  }
  return chat.slice(before.length);
}
