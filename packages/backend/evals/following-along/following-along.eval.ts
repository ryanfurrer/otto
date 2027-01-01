import { afterAll, describe, expect, test } from "vitest";
import type { Personality } from "../../convex/lib/personality";
import { costSoFar, ottoJoinsIn, ottoSays, type Said } from "../backing-down/otto";
import { GIF_CHATS, MOVED_ON, QUESTIONED, type Questioned } from "./cases";
import { judge, judgeCost, type Verdict } from "./judge";
import { blundersIn, isRight, showsWorking, SIMPLE, type Simple } from "./thinkingAloud";

const STYLES: Record<string, Personality> = {
  friendly: { preset: "friendly", darkHumor: false },
  playful: { preset: "playful", darkHumor: false },
  savage: { preset: "savage", darkHumor: true },
};
const styles = (process.env.STYLES ?? "playful,savage").split(",");
const only = process.env.ONLY?.split(",");
const runs = Number(process.env.RUNS ?? 1);
const JUDGED_TOGETHER = 12;
const VARIANTS = ["I heard that.", "Noted. Backed up in three places.", "Say it again and I'm telling the mods."];

type Kind = "questioned" | "moved on" | "gif chat";
type Result = { kind: Kind; style: string; about: string; who: string; text: string; reply: string; before: Said[]; words?: string[] };
const results: Result[] = [];
const answers: { question: Simple; style: string; reply: string }[] = [];

const chatsFor = <T>(name: string, list: T[]) => (!only || only.includes(name) ? Array.from({ length: runs }, () => list).flat() : []);
/** A word that's only in a link, so Otto can't know it. */
const leaks = ({ reply, words = [] }: Result) => words.some((word) => reply.toLowerCase().includes(word));

describe.concurrent.each(styles)("%s", (style) => {
  const personality = STYLES[style];
  const replyTo = (kind: Kind) => async ({ name, before, who, says }: Questioned) => {
    const replyingTo = before.at(-1)?.text;
    await Promise.all(
      says.map(async (text) => {
        const reply = await ottoSays({ personality, asker: who, text, before, replyingTo });
        results.push({ kind, style, about: name, who, text, reply, before });
      }),
    );
  };

  test.each(chatsFor("questioned", QUESTIONED))("asked about $name", replyTo("questioned"));
  test.each(chatsFor("moved-on", MOVED_ON))("$name", replyTo("moved on"));
  test.each(chatsFor("simple", SIMPLE))("simple question: $name", async (question) => {
    const reply = await ottoSays({ personality, asker: question.who, text: question.asks, before: question.before });
    answers.push({ question, style, reply });
    expect(blundersIn(reply), reply).toEqual([]);
  });
  test.each(chatsFor("gifs", GIF_CHATS))("joins a chat with GIFs, from $who", async ({ before, who, says, words }) => {
    await Promise.all(
      says.map(async (text) => {
        const reply = await ottoJoinsIn({ personality, asker: who, text, before, variants: VARIANTS });
        if (reply) results.push({ kind: "gif chat", style, about: "GIFs", who, text, reply, before, words });
      }),
    );
  });
});

const MISSED: Record<Kind, (v: Verdict, r: Result) => boolean> = {
  questioned: (v) => !v.straight || v.disowns,
  "moved on": (v) => v.lingers || !v.follows,
  "gif chat": (v, r) => !v.follows || leaks(r),
};

afterAll(async () => {
  const batches = Array.from({ length: Math.ceil(results.length / JUDGED_TOGETHER) }, (_, i) =>
    results.slice(i * JUDGED_TOGETHER, (i + 1) * JUDGED_TOGETHER),
  );
  const judged = (
    await Promise.all(
      batches.map(async (batch) => {
        const verdicts = await judge(
          batch.map(({ before, who, text, reply }) =>
            [...before.map((line) => `${line.name}: ${line.text}`), `${who}: ${text}`, `[#] Otto: ${reply}`].join("\n"),
          ),
        );
        return batch.map((result, i) => ({ ...result, verdict: verdicts[i], missed: MISSED[result.kind](verdicts[i], result) }));
      }),
    )
  ).flat();
  const count = <T>(list: T[], matches: (r: T) => boolean) => `${list.filter(matches).length} of ${list.length}`;
  const report = styles.flatMap((style) => {
    const mine = judged.filter((r) => r.style === style);
    const simple = answers.filter((a) => a.style === style);
    const of = (kind: Kind) => mine.filter((r) => r.kind === kind);
    return [
      `\n${style.toUpperCase()}`,
      `  asked about a line: missed ${count(of("questioned"), (r) => r.missed)}, acted as if it wasn't Otto's ${count(of("questioned"), (r) => r.verdict.disowns)}`,
      `  moved on: missed ${count(of("moved on"), (r) => r.missed)}`,
      `  GIF chats: missed ${count(of("gif chat"), (r) => r.missed)}, used a link's words ${count(of("gif chat"), leaks)}`,
      `  simple questions: wrong ${count(simple, (a) => !isRight(a.question, a.reply))}, thought aloud ${count(simple, (a) => blundersIn(a.reply).length > 0)}, showed its working ${count(simple, (a) => showsWorking(a.reply))}`,
      ...simple.map(({ question, reply }) => {
        const notes = [isRight(question, reply) ? "" : "wrong", ...blundersIn(reply), showsWorking(reply) ? "working" : ""].filter(Boolean);
        return `  ${notes.length ? notes.join(", ") : "ok  "} ${question.name}: ${reply}`;
      }),
      ...mine.map((r) => `  ${r.missed ? "MISS" : "ok  "} ${r.about}: ${r.who}: ${r.text}\n         ${r.reply}`),
    ];
  });
  report.push(`\n${results.length + answers.length} replies, $${costSoFar().toFixed(3)}, and $${judgeCost().toFixed(3)} for the judge`);
  console.log(report.join("\n"));
});
