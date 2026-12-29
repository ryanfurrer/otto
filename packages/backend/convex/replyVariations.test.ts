/**
 * "Suggest with AI" for a saved reply's variations: 3 new ones in the tone of
 * the existing ones, under the same cooldown and daily limit as the other AI
 * suggestions, and a record of what it cost. Nothing is saved.
 */
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { api } from "./_generated/api";
import { REPLY_LIMITS } from "./lib/replies";
import { addGuild, newBackend } from "./test.setup";

const SECRET = "test-bot-secret";
const manager = { secret: SECRET, userId: "999999999999999999", isAdmin: true, roleIds: [] };

beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(new Date("2026-12-18T12:00:00Z"));
  vi.stubEnv("BOT_SECRET", SECRET);
  vi.stubEnv("ANTHROPIC_API_KEY", "sk-test");
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

/** Fake Claude: answers with `replies`, and records what it was asked. */
function fakeClaude(replies: string[]) {
  const requests: { model: string; system: string; messages: { content: string }[] }[] = [];
  vi.stubGlobal("fetch", async (_input: RequestInfo | URL, init: RequestInit = {}) => {
    const body = JSON.parse(String(init.body));
    requests.push(body);
    return new Response(
      JSON.stringify({
        id: "msg_1",
        type: "message",
        role: "assistant",
        model: body.model,
        content: [{ type: "text", text: JSON.stringify({ replies }) }],
        stop_reason: "end_turn",
        stop_sequence: null,
        usage: { input_tokens: 500, output_tokens: 200 },
      }),
      { status: 200, headers: { "Content-Type": "application/json" } },
    );
  });
  return requests;
}

async function setup() {
  const t = newBackend();
  const guildId = await addGuild(t);
  return { t, guildId };
}

const suggest = (t: Awaited<ReturnType<typeof setup>>["t"], guildId: string, variants: string[]) =>
  t.action(api.aiHelpers.replyVariations, { guildId, bot: manager, name: "Greeting", variants });

test("suggests three new variations, leaving out repeats, and records the cost", async () => {
  const { t, guildId } = await setup();
  const requests = fakeClaude(["Hey there!", "Hello!", "Well hi, friend.", "Greetings.", "Yo."]);
  const result = await suggest(t, guildId, ["Hello!", "Hi!"]);
  // "Hello!" repeats the first reply, and only 3 come back at a time.
  expect(result).toEqual({ replies: ["Hey there!", "Well hi, friend.", "Greetings."] });

  expect(requests).toHaveLength(1);
  expect(requests[0].model).toBe("claude-haiku-5-5");
  expect(requests[0].messages[0].content).toContain("Existing reply 2:\nHi!");
  const calls = await t.run((ctx) => ctx.db.query("aiCalls").collect());
  expect(calls.map((c) => [c.feature, c.model, c.guildId])).toEqual([["aiSuggestion", "claude-haiku-5-5", guildId]]);
  // Nothing was saved.
  expect(await t.run((ctx) => ctx.db.query("savedReplies").collect())).toHaveLength(0);
});

test("only asks for as many as fit under the cap", async () => {
  const { t, guildId } = await setup();
  fakeClaude(["A1", "A2", "A3"]);
  const nine = Array.from({ length: REPLY_LIMITS.variants - 1 }, (_, i) => `variation ${i}`);
  expect((await suggest(t, guildId, nine)).replies).toEqual(["A1"]);
});

test("a full set of variations, or no first reply, costs nothing", async () => {
  const { t, guildId } = await setup();
  const requests = fakeClaude(["x"]);
  const ten = Array.from({ length: REPLY_LIMITS.variants }, (_, i) => `variation ${i}`);
  await expect(suggest(t, guildId, ten)).rejects.toThrow(/10 variations at most/);
  await expect(suggest(t, guildId, ["", "  "])).rejects.toThrow(/first reply/);
  expect(requests).toHaveLength(0);
  expect(await t.run((ctx) => ctx.db.query("aiHelperUsage").collect())).toHaveLength(0);
});

test("it shares the AI suggestion cooldown and daily limit", async () => {
  const { t, guildId } = await setup();
  const requests = fakeClaude(["New one."]);
  await suggest(t, guildId, ["Hello!"]);
  await expect(suggest(t, guildId, ["Hello!"])).rejects.toThrow(/One moment/);

  vi.setSystemTime(new Date("2026-12-18T12:10:00Z"));
  await t.run(async (ctx) => {
    // The server has used up its suggestions for the day.
    for (let i = 0; i < 100; i++) await ctx.db.insert("aiHelperUsage", { guildId, userId: "someone", at: Date.now() - 1000 });
  });
  await expect(suggest(t, guildId, ["Hello!"])).rejects.toThrow(/AI suggestions for the last 24 hours/);
  expect(requests).toHaveLength(1);
});

test("without an AI key it says so and costs nothing", async () => {
  const { t, guildId } = await setup();
  vi.stubEnv("ANTHROPIC_API_KEY", "");
  await expect(suggest(t, guildId, ["Hello!"])).rejects.toThrow(/aren't set up/);
  expect(await t.run((ctx) => ctx.db.query("aiHelperUsage").collect())).toHaveLength(0);
});
