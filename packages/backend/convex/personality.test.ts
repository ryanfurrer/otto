/** A server's personality: who can set it, and that every line Otto writes for members uses it. */
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { api } from "./_generated/api";
import { MAX_PERSONALITY_NOTES } from "./lib/personality";
import { addGuild, addGuildWithAi, newBackend } from "./test.setup";

const SECRET = "test-bot-secret";
beforeEach(() => {
  vi.stubEnv("BOT_SECRET", SECRET);
  vi.stubEnv("ANTHROPIC_API_KEY", "sk-test");
});
afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

type T = ReturnType<typeof newBackend>;
const as = (isAdmin: boolean) => ({
  secret: SECRET,
  userId: isAdmin ? "9" : "8",
  roleIds: [],
  isAdmin,
});
const settings = (t: T, guildId: string) => t.query(api.guilds.getSettings, { guildId, bot: as(true) });
const change = (t: T, guildId: string, changes: { personality?: "friendly" | "savage"; darkHumor?: boolean; personalityNotes?: string }, isAdmin = true) =>
  t.mutation(api.guilds.updateSettings, { guildId, bot: as(isAdmin), ...changes });

test("a server starts Playful, and an admin can change it and clear the description", async () => {
  const t = newBackend();
  const guildId = await addGuildWithAi(t);
  expect(await settings(t, guildId)).toMatchObject({ personality: "playful", darkHumor: false, personalityNotes: "" });

  await change(t, guildId, { personality: "savage", personalityNotes: "  Talks like a pirate.  " });
  expect(await settings(t, guildId)).toMatchObject({ personality: "savage", personalityNotes: "Talks like a pirate." });

  await change(t, guildId, { personalityNotes: "  " });
  expect(await settings(t, guildId)).toMatchObject({ personality: "savage", personalityNotes: "" });
});

test("members can't change it, nor can anyone while AI features are off, and long descriptions are refused", async () => {
  const t = newBackend();
  const guildId = await addGuildWithAi(t);
  await expect(change(t, guildId, { personality: "savage" }, false)).rejects.toThrow();
  await expect(change(t, guildId, { darkHumor: true }, false)).rejects.toThrow();
  await expect(change(t, guildId, { personalityNotes: "a".repeat(MAX_PERSONALITY_NOTES + 1) })).rejects.toThrow(/300 characters/);
  expect(await settings(t, guildId)).toMatchObject({ personality: "playful", personalityNotes: "" });

  const off = newBackend();
  const offId = await addGuild(off);
  await expect(change(off, offId, { darkHumor: true })).rejects.toThrow(/Turn them on first/);
  await expect(change(off, offId, { personality: "savage" })).rejects.toThrow(/Turn them on first/);
});

test("deleting a server's data clears its personality, and restoring brings it back", async () => {
  const t = newBackend();
  const guildId = await addGuildWithAi(t);
  await change(t, guildId, { personality: "savage", darkHumor: true, personalityNotes: "Talks like a pirate." });
  await t.mutation(api.guildData.deleteData, { guildId, bot: as(true) });
  expect(await settings(t, guildId)).toMatchObject({ personality: "playful", darkHumor: false, personalityNotes: "" });

  const deletion = await t.query(api.guildData.pendingDeletion, { guildId, bot: as(true) });
  await t.mutation(api.guildData.restoreData, { guildId, bot: as(true), deletionId: deletion!._id });
  expect(await settings(t, guildId)).toMatchObject({
    personality: "savage",
    darkHumor: true,
    personalityNotes: "Talks like a pirate.",
  });
});

let lastRequest: { messages: unknown; output_config: { format: { schema: { properties: object } } } };

/** Claude's system prompt for each call, answering with `output`. */
function systemPrompts(output: unknown) {
  const prompts: string[] = [];
  vi.stubGlobal("fetch", async (_url: unknown, init: RequestInit) => {
    const body = JSON.parse(String(init.body));
    lastRequest = body;
    prompts.push(JSON.stringify(body.system));
    return Response.json({
      id: "msg_1",
      type: "message",
      role: "assistant",
      model: body.model,
      content: [{ type: "text", text: JSON.stringify(output) }],
      stop_reason: "end_turn",
      stop_sequence: null,
      usage: { input_tokens: 400, output_tokens: 20 },
    });
  });
  return prompts;
}

const chat = { secret: SECRET, channelName: "general", askerName: "Sam", recent: [] };
const LINES = {
  "an @Otto answer": async (t: T, guildId: string) => {
    const prompts = systemPrompts({ chatting: false, heat: "calm", lines: [], take: "none", votes: [], tally: [], reply: "Paris." });
    await t.action(api.replies.answer, { ...chat, guildId, userId: "u1", question: "capital of France?" });
    return prompts;
  },
  "a comeback": async (t: T, guildId: string) => {
    const prompts = systemPrompts({ wantsAnswer: false, heat: "calm", lines: ["Rude."] });
    const replyingTo = { name: "Otto", text: "Beep.", bot: true, own: true, chatLine: true };
    await t.action(api.replies.answer, { ...chat, guildId, userId: "u1", question: "no you", replyingTo });
    return prompts;
  },
  "an adapted reply": async (t: T, guildId: string) => {
    const replyId = await t.run((ctx) =>
      ctx.db.insert("savedReplies", {
        guildId,
        name: "Clanker",
        triggers: ["clanker"],
        reply: "Beep.",
        enabled: true,
        anyMessage: true,
        aiAdapts: true,
        updatedAt: 0,
      }),
    );
    const prompts = systemPrompts({ stayQuiet: false, heat: "calm", lines: ["Rude."] });
    await t.action(api.replies.adaptChatReply, { ...chat, guildId, replyId, message: "clanker" });
    return prompts;
  },
};

test.each(Object.entries(LINES))("%s uses the server's personality, and slurs stay banned", async (_, write) => {
  const t = newBackend();
  const guildId = await addGuildWithAi(t);
  await change(t, guildId, { personality: "savage", personalityNotes: "Talks like a pirate." });
  const [prompt] = await write(t, guildId);
  expect(prompt).toContain("Savage:");
  expect(prompt).not.toContain("Playful:");
  expect(prompt).toContain("Talks like a pirate.");
  expect(prompt).toMatch(/Never use slurs[^"]*"$/);
});

test.each(Object.entries(LINES))("%s has dark humor only when a Savage server turns it on, and never about a member's self-harm", async (_, write) => {
  const promptWith = async (changes: Parameters<typeof change>[2]) => {
    const t = newBackend();
    const guildId = await addGuildWithAi(t);
    await change(t, guildId, changes);
    return (await write(t, guildId))[0];
  };
  const on = await promptWith({ personality: "savage", darkHumor: true });
  expect(on).toContain("Dark humor is on");
  expect(on).not.toContain("Don't joke about suicide");
  expect(on).toMatch(/wish them dead or hurt.*Never joke about a member's own self-harm or suicide\."$/);
  for (const changes of [{ personality: "savage" }, { personality: "friendly", darkHumor: true }] as const) {
    const off = await promptWith(changes);
    expect(off).not.toContain("Dark humor is on");
    expect(off).toContain("Don't joke about suicide");
  }
});

test.each(Object.entries(LINES))("%s judges how the person is acting before writing, and only Savage may swear at the top", async (_, write) => {
  const ask = async (personality: "friendly" | "savage") => {
    const t = newBackend();
    const guildId = await addGuildWithAi(t);
    await change(t, guildId, { personality });
    await write(t, guildId);
    return lastRequest;
  };
  const savage = await ask("savage");
  const fields = Object.keys(savage.output_config.format.schema.properties);
  expect(fields.indexOf("heat")).toBeGreaterThanOrEqual(0);
  expect(fields.indexOf("heat")).toBeLessThan(fields.indexOf("lines"));
  expect(JSON.stringify(savage.messages)).toMatch(/swear in all three/);
  expect(JSON.stringify((await ask("friendly")).messages)).not.toMatch(/swear/);
});
