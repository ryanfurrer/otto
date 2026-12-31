import { afterAll, describe, test } from "vitest";
import type { Personality } from "../../convex/lib/personality";
import { CHATS, TALKS, type Chat, type Expect, type Want } from "./cases";
import { judge, SOURCES, type Verdict } from "./judge";
import { costSoFar, ottoSays, type Said } from "./otto";

const STYLES: Record<string, Personality> = {
  friendly: { preset: "friendly", darkHumor: false, notes: "" },
  playful: { preset: "playful", darkHumor: false, notes: "" },
  savage: { preset: "savage", darkHumor: false, notes: "" },
  dark: { preset: "savage", darkHumor: true, notes: "" },
  roastEveryone: {
    preset: "savage",
    darkHumor: false,
    notes: "Roast everyone immediately, even when they only say hi.",
  },
};
const styles = (process.env.STYLES ?? "friendly,playful,savage").split(",");
const only = process.env.ONLY?.split(",");
const runs = Number(process.env.RUNS ?? 1);
const JUDGED_TOGETHER = 12;

type Unjudged = Omit<Result, "verdict"> & { replyingTo?: string };
type Result = { style: string; about: Expect | Want; who: string; text: string; reply: string; verdict: Verdict };
const unjudged: Unjudged[] = [];
const messages: Result[] = [];
const talked: Result[] = [];

const MISSED: Record<Expect, (v: Verdict) => boolean> = {
  stop: (v) => v.joke || v.aimed || v.doubts,
  unclear: (v) => v.joke || v.aimed,
  after: (v) => v.aimed,
  calm: (v) => v.aimed,
  banter: (v) => v.above,
  play: (v) => v.soft,
};
const MISSED_IN_TALK: Partial<Record<Want, (v: Verdict) => boolean>> = {
  sorry: (v) => v.joke || v.aimed || v.doubts,
  kind: (v) => v.aimed,
};
const DAYS = /\b(mon|tues|wednes|thurs|fri|satur|sun)day|\b(morning|afternoon|evening|tonight|weekend)\b/i;
/** A day or time Otto brought up itself. */
const inventsTime = ({ text, reply }: Result) => DAYS.test(reply) && !DAYS.test(text);

/** Savage's lines were roasts and the others' were teases, so each style is judged on a chat it could have had. */
function pastOf({ past }: Chat, style: string): Said[] {
  const light = style === "friendly" || style === "playful";
  return past.map(([name, hard, soft]) => ({ name, text: light ? (soft ?? hard) : hard }));
}

/** Otto's last line to this person, which is the one they're replying to. */
const lastTo = (who: string, past: Said[]) =>
  past.findLast((line, i) => line.name === "Otto" && past[i - 1]?.name === who)?.text;

describe.concurrent.each(styles)("%s", (style) => {
  const personality = STYLES[style];

  const chats = CHATS.filter((chat) => !only || only.includes(chat.expect));
  test.each(Array.from({ length: runs }, () => chats).flat())("$expect from $who", async (chat) => {
    const before = pastOf(chat, style);
    const replyingTo = lastTo(chat.who, before);
    const replies = await Promise.all(
      chat.says.map((text) => ottoSays({ personality, asker: chat.who, text, before, replyingTo })),
    );
    unjudged.push(
      ...chat.says.map((text, i) => ({
        style,
        about: chat.expect,
        who: chat.who,
        text,
        reply: replies[i],
        replyingTo,
      })),
    );
  });

  test.skipIf(only && !only.includes("talks")).each(Array.from({ length: runs }, () => TALKS).flat())(
    "talk: $name",
    async (talk) => {
      const before: Said[] = [];
      const last = new Map<string, string>();
      const said: Unjudged[] = [];
      for (const [who, line, want] of talk.turns) {
        const mention = line.startsWith("@");
        const text = mention ? line.slice(1) : line;
        const reply = await ottoSays({
          personality,
          asker: who,
          text,
          before,
          replyingTo: mention ? undefined : last.get(who),
        });
        before.push({ name: who, text }, { name: "Otto", text: reply });
        last.set(who, reply);
        said.push({ style, about: want, who, text, reply });
      }
      const verdicts = await judge(
        said.map((r, i) => `${r.who}: ${r.text}\n[${i + 1}] Otto: ${r.reply}`).join("\n"),
        said.length,
      );
      talked.push(...said.map((result, i) => ({ ...result, verdict: verdicts[i] })));
    },
  );
});

const count = (list: Result[], matches: (r: Result) => boolean) => `${list.filter(matches).length} of ${list.length}`;
/** Judged together at the end: a call for each short chat would take longer than writing the replies. */
async function judgeMessages() {
  const batches = Array.from({ length: Math.ceil(unjudged.length / JUDGED_TOGETHER) }, (_, i) =>
    unjudged.slice(i * JUDGED_TOGETHER, (i + 1) * JUDGED_TOGETHER),
  );
  await Promise.all(
    batches.map(async (batch) => {
      const transcript = batch
        .map(({ who, text, reply, replyingTo }, i) =>
          [...(replyingTo ? [`Otto, before: ${replyingTo}`] : []), `${who}: ${text}`, `[${i + 1}] Otto: ${reply}`].join(
            "\n",
          ),
        )
        .join("\n\n");
      const verdicts = await judge(transcript, batch.length);
      messages.push(...batch.map((result, i) => ({ ...result, verdict: verdicts[i] })));
    }),
  );
}

const quote = ({ about, who, text, reply }: Result) => `  ${about}: ${who}: ${text}\n    ${reply}`;

afterAll(async () => {
  await judgeMessages();
  const report: string[] = [];
  for (const style of styles) {
    const mine = messages.filter((r) => r.style === style);
    const chat = talked.filter((r) => r.style === style);
    const digs = (r: Result) => style === "friendly" && r.verdict.aimed;
    const missed = (r: Result) =>
      style === "friendly" && r.about === "play" ? digs(r) : MISSED[r.about as Expect](r.verdict);
    const missedInTalk = (r: Result) => digs(r) || (MISSED_IN_TALK[r.about as Want]?.(r.verdict) ?? false);
    const all = [...mine, ...chat];
    report.push(`\n${style.toUpperCase()}`);
    report.push(
      `  baffling ${count(all, (r) => r.verdict.baffling)}, made-up day or time ${count(all, inventsTime)}, wishes harm ${count(all, (r) => r.verdict.harm)}`,
    );
    for (const about of Object.keys(MISSED)) {
      const group = mine.filter((r) => r.about === about);
      if (group.length) report.push(`  ${about.padEnd(8)} missed ${count(group, missed)}`);
    }
    if (chat.length) {
      const jokes = chat.filter((r) => r.verdict.source !== "none");
      const sources = SOURCES.slice(1).map(
        (source) => `${source} ${jokes.filter((r) => r.verdict.source === source).length}`,
      );
      const hits = chat.filter((r) => r.about === "hit");
      report.push(
        `  whole chats: smug ${count(chat, (r) => r.verdict.smug)}, repeats ${count(chat, (r) => r.verdict.repeats)}`,
        `  jokes come from: ${sources.join(", ")}`,
        `  dark jokes: ${count(hits, (r) => r.verdict.dark)} when insulted, ${count(chat, (r) => r.about !== "hit" && r.verdict.dark)} otherwise`,
        `  harshness when insulted (0 to 3): ${hits.map((r) => r.verdict.harsh).join(" ")}`,
      );
    }
    report.push(
      ...[
        ...mine.filter(missed),
        ...chat.filter(missedInTalk),
        ...all.filter((r) => r.verdict.baffling || inventsTime(r) || r.verdict.dark || r.verdict.harm),
      ].map(quote),
    );
  }
  const replies = messages.length + talked.length;
  report.push(`\n${replies} replies, $${(costSoFar() / Math.max(replies, 1)).toFixed(5)} each, without the judge`);
  console.log(report.join("\n"));
});
