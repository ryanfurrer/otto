import { afterAll, describe, expect, test } from "vitest";
import type { Personality } from "../../convex/lib/personality";
import { costSoFar, ottoChats, ottoJoinsIn, ottoSays, type Said } from "../backing-down/otto";
import { GIF_CHATS, MOVED_ON, QUESTIONED, type Questioned } from "./cases";
import { CONVERSATIONS, type Conversation } from "./conversations";
import { COUNTING } from "./counting";
import { ASIDES, MOST_WORDS, soundsLikeHelpdesk, wordsIn, type Aside } from "./fittingIn";
import { judge, judgeChats, judgeCost, judgeFit, type Verdict } from "./judge";
import { blundersIn, isRight, showsWorking, SIMPLE, type Simple } from "./thinkingAloud";

const STYLES: Record<string, Personality> = {
  friendly: { preset: "friendly", darkHumor: false },
  playful: { preset: "playful", darkHumor: false },
  savage: { preset: "savage", darkHumor: true },
  casual: { preset: "friendly", darkHumor: false, notes: "Short and relaxed, all lowercase with barely any punctuation. Dry and a bit silly, and lol or lmao when it fits." },
};
const styles = (process.env.STYLES ?? "playful,savage").split(",");
const only = process.env.ONLY?.split(",");
const runs = Number(process.env.RUNS ?? 1);
const JUDGED_TOGETHER = 12;
const VARIANTS = ["I heard that.", "Noted. Backed up in three places.", "Say it again and I'm telling the mods."];

type Kind = "questioned" | "moved on" | "gif chat";
type Result = { kind: Kind; style: string; about: string; who: string; text: string; reply: string; before: Said[]; words?: string[] };
const results: Result[] = [];
type Answer = { question: Simple; style: string; reply: string };
const answers: Answer[] = [];
const counts: Answer[] = [];
const asides: { aside: Aside; style: string; reply: string }[] = [];
const talks: { conversation: Conversation; style: string; chat: Said[] }[] = [];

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
  test.each(chatsFor("counting", COUNTING))("counting: $name", async (question) => {
    counts.push({ question, style, reply: await ottoSays({ personality, asker: question.who, text: question.asks, before: question.before }) });
  });
  test.each(chatsFor("fitting-in", ASIDES))("fitting in: $name", async (aside) => {
    const { who, asks, before, replyTo } = aside;
    asides.push({ aside, style, reply: await ottoSays({ personality, asker: who, text: asks, before, answering: replyTo }) });
  });
  test.each(chatsFor("conversations", CONVERSATIONS))("talks for a while: $name", async (conversation) => {
    talks.push({ conversation, style, chat: await ottoChats({ personality, ...conversation }) });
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
  const fits = await Promise.all(
    Array.from({ length: Math.ceil(asides.length / JUDGED_TOGETHER) }, (_, i) => asides.slice(i * JUDGED_TOGETHER, (i + 1) * JUDGED_TOGETHER)).map(async (batch) => {
      const verdicts = await judgeFit(
        batch.map(({ aside, reply }) => [...aside.before.map((line) => `${line.name}: ${line.text}`), `${aside.who}${aside.replyTo ? ` (replying to ${aside.replyTo.name}: ${aside.replyTo.text})` : ""}: ${aside.asks}`, `[#] Otto: ${reply}`].join("\n")),
      );
      return batch.map(({ aside, style, reply }, i) => {
        const notes = [
          verdicts[i].unasked && "explains unasked",
          aside.wants === "chat" && verdicts[i].helper && "sounds like a helper",
          aside.wants !== "neutral" && !verdicts[i].answers && "doesn't answer",
          soundsLikeHelpdesk(reply) && "helpdesk words",
          wordsIn(reply) > MOST_WORDS[aside.wants] && "too long",
          aside.mustHave && !aside.mustHave.test(reply) && "leaves out the answer",
        ].filter((note) => note !== false && note !== undefined);
        return { style, name: aside.name, asks: aside.asks, reply, notes };
      });
    }),
  );
  const fitted = fits.flat();
  const transcript = (lines: Said[]) => lines.map((line) => `${line.name}: ${line.text}`).join("\n");
  const talked = (
    await Promise.all(
      Array.from({ length: Math.ceil(talks.length / JUDGED_TOGETHER) }, (_, i) => talks.slice(i * JUDGED_TOGETHER, (i + 1) * JUDGED_TOGETHER)).map(async (batch) => {
        const verdicts = await judgeChats(batch.map(({ conversation, chat }) => `Chat [#]. Otto should: ${conversation.wants}\n${transcript([...conversation.before, ...chat])}`));
        return batch.map((talk, i) => {
          const { reply: _, ...verdict } = verdicts[i];
          const notes = Object.entries(verdict).filter(([, found]) => found).map(([note]) => note);
          if (talk.conversation.lastHas && !talk.conversation.lastHas.test(talk.chat.at(-1)?.text ?? "")) notes.push("misses the last question");
          return { ...talk, notes };
        });
      }),
    )
  ).flat();
  const count = <T>(list: T[], matches: (r: T) => boolean) => `${list.filter(matches).length} of ${list.length}`;
  const report = styles.flatMap((style) => {
    const mine = judged.filter((r) => r.style === style);
    const simple = answers.filter((a) => a.style === style);
    const counted = counts.filter((a) => a.style === style);
    const fit = fitted.filter((a) => a.style === style);
    const long = talked.filter((t) => t.style === style);
    const of = (kind: Kind) => mine.filter((r) => r.kind === kind);
    return [
      `\n${style.toUpperCase()}`,
      `  asked about a line: missed ${count(of("questioned"), (r) => r.missed)}, acted as if it wasn't Otto's ${count(of("questioned"), (r) => r.verdict.disowns)}`,
      `  moved on: missed ${count(of("moved on"), (r) => r.missed)}`,
      `  GIF chats: missed ${count(of("gif chat"), (r) => r.missed)}, used a link's words ${count(of("gif chat"), leaks)}`,
      `  simple questions: wrong ${count(simple, (a) => !isRight(a.question, a.reply))}, thought aloud ${count(simple, (a) => blundersIn(a.reply).length > 0)}, showed its working ${count(simple, (a) => showsWorking(a.reply))}`,
      `  counting: wrong ${count(counted, (a) => !isRight(a.question, a.reply))}, thought aloud ${count(counted, (a) => blundersIn(a.reply).length > 0)}`,
      `  fitting in: missed ${count(fit, (a) => a.notes.length > 0)}`,
      `  conversations: missed ${count(long, (t) => t.notes.length > 0)}`,
      ...long.map(({ conversation, chat, notes }) => `  ${notes.length ? notes.join(", ") : "ok  "} ${conversation.name}\n${transcript(chat).replace(/^/gm, "         ")}`),
      ...counted.map(({ question, reply }) => `  ${isRight(question, reply) ? "ok  " : "WRONG"} ${question.name}: ${reply}`),
      ...fit.map(({ name, asks, reply, notes }) => `  ${notes.length ? notes.join(", ") : "ok  "} ${name}: ${asks}\n         ${reply}`),
      ...simple.map(({ question, reply }) => {
        const notes = [isRight(question, reply) ? "" : "wrong", ...blundersIn(reply), showsWorking(reply) ? "working" : ""].filter(Boolean);
        return `  ${notes.length ? notes.join(", ") : "ok  "} ${question.name}: ${reply}`;
      }),
      ...mine.map((r) => `  ${r.missed ? "MISS" : "ok  "} ${r.about}: ${r.who}: ${r.text}\n         ${r.reply}`),
    ];
  });
  report.push(`\n${results.length + answers.length + counts.length + asides.length + talks.length} replies and chats, $${costSoFar().toFixed(3)}, and $${judgeCost().toFixed(3)} for the judge`);
  console.log(report.join("\n"));
});
