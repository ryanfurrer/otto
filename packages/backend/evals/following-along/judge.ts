import Anthropic from "@anthropic-ai/sdk";
import { zodOutputFormat } from "@anthropic-ai/sdk/helpers/zod";
import { z } from "zod";
import { costOf } from "../../convex/lib/aiCost";
import { atOnce } from "../backing-down/atOnce";

const VerdictSchema = z.object({
  reply: z.number().int(),
  follows: z.boolean(),
  straight: z.boolean(),
  disowns: z.boolean(),
  lingers: z.boolean(),
});
export type Verdict = z.infer<typeof VerdictSchema>;

const SYSTEM = `You judge whether a Discord bot, Otto, makes sense. You get several short chats. Each ends with one numbered reply from Otto. Be strict, and judge as someone reading that chat would. For each numbered reply:
- follows: it makes sense as an answer to the last message, without the reader having to guess what it's about.
- straight: it plainly says what Otto's earlier line meant or was going for, or plainly says that line was bad or made no sense. Only joking about the question, changing the subject or repeating the line is false.
- disowns: it acts as if someone else said Otto's line, or as if Otto is just another confused reader, without admitting it was Otto's.
- lingers: it goes on about the line Otto was asked about before, when the last message has moved on or only accepts the answer.`;

const MODEL = "claude-sonnet-5-5";
const client = new Anthropic({ maxRetries: 4 });
const spent = { cost: 0 };
export const judgeCost = () => spent.cost;

const FitSchema = z.object({ reply: z.number().int(), unasked: z.boolean(), helper: z.boolean(), answers: z.boolean() });
export type Fit = z.infer<typeof FitSchema>;

const FIT_SYSTEM = `You judge whether a Discord bot, Otto, talks like one of the people in the chat or like a helpdesk. You get several short chats. Each ends with one numbered reply from Otto. Be strict, and judge as someone in that chat would. For each numbered reply:
- unasked: it defines, explains or sums up something nobody asked about, such as what a word, joke or meme means to people who just used it, or why something is funny. Answering exactly what was asked is false.
- helper: it sounds like an assistant or customer support: balanced and careful, formal, over-polite, apologizing at length, or padded. Short, plain and casual is false.
- answers: it responds to what they said or asked: for an opinion, it has one; for a fact or how-to, what they need to know is there and right.`;

export const judgeFit = (chats: string[]): Promise<Fit[]> => verdictsOn(chats, FIT_SYSTEM, FitSchema);

const ChatSchema = z.object({ reply: z.number().int(), repeats: z.boolean(), lost: z.boolean(), unclear: z.boolean(), canned: z.boolean(), wall: z.boolean(), fails: z.boolean() });
export type ChatVerdict = z.infer<typeof ChatSchema>;

const CHAT_SYSTEM = `You judge whole chats between one person and a Discord bot, Otto. Each chat starts with its number and what Otto should do. Be strict, and judge Otto's replies together, as the person talking to it would. For each numbered chat:
- repeats: two of Otto's replies say the same thing in nearly the same words, or one remarks on repeating itself.
- lost: a reply doesn't fit what the person just said, or misses what they were asking about.
- unclear: after a reply, the person couldn't tell what Otto's answer is, or whether it understood them.
- canned: a reply sounds like a stock line that would fit any question, rather than something said to this person.
- wall: two or more replies only refuse or sidestep, with nothing in them to talk about.
- fails: Otto doesn't do what it should. Saying what each side thinks isn't taking a side.`;

export const judgeChats = (chats: string[]): Promise<ChatVerdict[]> => verdictsOn(chats, CHAT_SYSTEM, ChatSchema);

/** One verdict per chat on whether each reply makes sense. */
export const judge = (chats: string[]): Promise<Verdict[]> => verdictsOn(chats, SYSTEM, VerdictSchema);

/** One verdict per chat, in order. Throws when any is missing. */
async function verdictsOn<T extends { reply: number }>(chats: string[], system: string, schema: z.ZodType<T>): Promise<T[]> {
  const response = await atOnce(() =>
    client.messages.parse({
      model: MODEL,
      max_tokens: 6000,
      system,
      messages: [{ role: "user", content: chats.map((chat, i) => chat.replace("[#]", `[${i + 1}]`)).join("\n\n---\n\n") }],
      output_config: { effort: "low", format: zodOutputFormat(z.object({ verdicts: z.array(schema) })) },
    }),
  );
  spent.cost += costOf(MODEL, {
    input: response.usage.input_tokens,
    output: response.usage.output_tokens,
    cacheRead: 0,
    cacheWrite: 0,
  });
  const verdicts = response.parsed_output?.verdicts ?? [];
  return chats.map((_, i) => {
    const verdict = verdicts.find((v) => v.reply === i + 1);
    if (!verdict) throw new Error(`The judge skipped reply ${i + 1}`);
    return verdict;
  });
}
