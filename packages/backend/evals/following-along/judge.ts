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

/** One verdict per chat, in order. Throws when any is missing. */
export async function judge(chats: string[]): Promise<Verdict[]> {
  const response = await atOnce(() =>
    client.messages.parse({
      model: MODEL,
      max_tokens: 6000,
      system: SYSTEM,
      messages: [{ role: "user", content: chats.map((chat, i) => chat.replace("[#]", `[${i + 1}]`)).join("\n\n---\n\n") }],
      output_config: { effort: "low", format: zodOutputFormat(z.object({ verdicts: z.array(VerdictSchema) })) },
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
