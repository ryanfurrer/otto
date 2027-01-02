/**
 * Any-message replies: saved replies a phrase in any message sets off. They
 * send a few in a row and then rest, stay in their channels, and never feed
 * the AI.
 */
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { api, internal } from "./_generated/api";
import type { Id } from "./_generated/dataModel";
import { LIMITS } from "./lib/limits";
import { chatReplyCandidates, matchReply } from "./lib/replies";
import { addGuild, addGuildWithAi, newBackend } from "./test.setup";

const SECRET = "test-bot-secret";
const MINUTE = 60_000;
const MEMBER = { userId: "111111111111111111", name: "Member" };
const CHANNEL = "333333333333333333";
const manager = { secret: SECRET, userId: "999999999999999999", isAdmin: true, roleIds: [] };

beforeEach(() => {
  vi.stubEnv("BOT_SECRET", SECRET);
  vi.useFakeTimers();
  vi.spyOn(Math, "random").mockReturnValue(0);
});
afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  vi.useRealTimers();
  vi.restoreAllMocks();
});

type Backend = ReturnType<typeof newBackend>;
type SaveArgs = (typeof api.replies.save)["_args"];

async function setup() {
  const t = newBackend();
  return { t, guildId: await addGuild(t) };
}

const save = (t: Backend, guildId: string, fields: Partial<SaveArgs> = {}) =>
  t.mutation(api.replies.save, {
    guildId,
    bot: manager,
    name: "Clanker",
    triggers: ["clanker"],
    reply: "Rude.",
    anyMessage: true,
    repliesBeforeRest: 3,
    ...fields,
  });

const fire = (t: Backend, guildId: string, ...replyIds: Id<"savedReplies">[]) =>
  t.mutation(api.replies.fireChatReply, { secret: SECRET, guildId, replyIds });

const listed = async (t: Backend, guildId: string) =>
  (await t.query(api.replies.list, { guildId, bot: manager })).replies[0];

test("it sends a few in a row, rests ten minutes, then starts over", async () => {
  const { t, guildId } = await setup();
  const id = await save(t, guildId);
  for (let i = 0; i < 3; i++) {
    expect((await fire(t, guildId, id)).text).toBe("Rude.");
    vi.advanceTimersByTime(MINUTE);
  }
  const { text, resting } = await fire(t, guildId, id);
  expect(text).toBeNull();
  expect(resting).toEqual([{ id, until: Date.now() + 9 * MINUTE }]);

  vi.advanceTimersByTime(10 * MINUTE);
  for (let i = 0; i < 3; i++) expect((await fire(t, guildId, id)).text).toBe("Rude.");
  expect((await fire(t, guildId, id)).text).toBeNull();
});

test("a quiet spell counts as the rest, so old replies don't use up the next run", async () => {
  const { t, guildId } = await setup();
  const id = await save(t, guildId);
  await fire(t, guildId, id);
  await fire(t, guildId, id);
  vi.advanceTimersByTime(11 * MINUTE);
  for (let i = 0; i < 3; i++) expect((await fire(t, guildId, id)).text).toBe("Rude.");
});

test("while the best match rests, the next one answers", async () => {
  const { t, guildId } = await setup();
  const first = await save(t, guildId, { repliesBeforeRest: 1 });
  const second = await save(t, guildId, { name: "Other", reply: "Still rude." });
  await fire(t, guildId, first, second);
  expect((await fire(t, guildId, first, second)).text).toBe("Still rude.");
});

test("a reply turned off, changed back, or from another server never fires", async () => {
  const { t, guildId } = await setup();
  const elsewhere = await addGuild(t, "888888888888888888");
  const id = await save(t, guildId);
  expect((await fire(t, elsewhere, id)).text).toBeNull();
  await save(t, guildId, { replyId: id, enabled: false });
  expect((await fire(t, guildId, id)).text).toBeNull();
  await save(t, guildId, { replyId: id, enabled: true, anyMessage: false });
  expect((await fire(t, guildId, id)).text).toBeNull();
});

test("saving needs a phrase, a rest and channels it can use", async () => {
  const { t, guildId } = await setup();
  await expect(save(t, guildId, { triggers: [], members: [MEMBER] })).rejects.toThrow(/at least one phrase/);
  await expect(save(t, guildId, { cooldownMinutes: 0 })).rejects.toThrow(/wait/);
  await expect(save(t, guildId, { channelMode: "only", channelIds: [] })).rejects.toThrow(/at least one channel/);
});

test("switching back to @Otto messages leaves no hidden settings behind", async () => {
  const { t, guildId } = await setup();
  const replyId = await save(t, guildId, {
    repliesBeforeRest: undefined,
    channelMode: "only",
    channelIds: [CHANNEL],
  });
  expect(await listed(t, guildId)).toMatchObject({
    anyMessage: true,
    chance: 1,
    cooldownMinutes: 10,
    repliesBeforeRest: 5,
    channelIds: [CHANNEL],
  });
  await save(t, guildId, { replyId, anyMessage: false });
  expect(await listed(t, guildId)).toMatchObject({ anyMessage: false, channelMode: "all", channelIds: [] });
  expect(await t.query(api.replies.chatRepliesForBot, { secret: SECRET })).toEqual([]);
});

test("the bot's live list has only turned-on any-message replies", async () => {
  const { t, guildId } = await setup();
  const id = await save(t, guildId);
  await save(t, guildId, { name: "Off", enabled: false });
  await save(t, guildId, { name: "Normal", anyMessage: false });
  const live = await t.query(api.replies.chatRepliesForBot, { secret: SECRET });
  expect(live).toHaveLength(1);
  expect(live[0].replies.map((r) => r.id)).toEqual([id]);
});

test("a member's any-message reply isn't also tried as an @Otto member reply", async () => {
  const { t, guildId } = await setup();
  await save(t, guildId, { members: [MEMBER] });
  const args = { secret: SECRET, guildId, userId: MEMBER.userId, text: "clanker" };
  expect(await t.mutation(api.replies.fireMemberReply, args)).toBeNull();
});

test("who, where and what decide which replies a message sets off, longest phrase first", () => {
  const base = { triggers: ["clanker"], enabled: true, anyMessage: true };
  const replies = [
    { ...base, name: "short" },
    { ...base, name: "long", triggers: ["you clanker"] },
    { ...base, name: "theirs", members: [MEMBER] },
    { ...base, name: "elsewhere", channelMode: "only" as const, channelIds: [CHANNEL] },
    { ...base, name: "mentions only", anyMessage: false },
    { ...base, name: "off", enabled: false },
  ];
  const names = (text: string, userId = "1", channelPath = ["2"]) =>
    chatReplyCandidates({ text, userId, channelPath }, replies).map((r) => r.name);
  expect(names("oh YOU, clanker!")).toEqual(["long", "short"]);
  expect(names("clanker", MEMBER.userId)).toEqual(["short", "theirs"]);
  expect(names("clanker", "1", ["thread", CHANNEL])).toEqual(["short", "elsewhere"]);
  expect(names("clankers")).toEqual([]);
});

test("asking Otto directly still gets it, but not from a channel it's kept out of", () => {
  const reply = { triggers: ["rules"], enabled: true, channelMode: "except" as const, channelIds: [CHANNEL] };
  expect(matchReply("the rules?", [reply], ["2"])?.reply).toBe(reply);
  expect(matchReply("the rules?", [reply], [CHANNEL])).toBeNull();
});

test("answering knows which replies are any-message, to keep jokes out of the AI's facts", async () => {
  const { t, guildId } = await setup();
  await save(t, guildId);
  const server = await t.query(internal.replies.forAnswer, { guildId });
  expect(server?.replies[0].anyMessage).toBe(true);
});

/** What Claude writes for an AI answer. */
const answered = (reply: string, chatting = false) => (chatting ? { chatting, heat: "calm", lines: [reply], take: "none", votes: [], tally: [], reply: "" } : { chatting, heat: "calm", lines: [], take: "none", votes: [], tally: [], reply });

/** Claude answers with `outputs` in turn, or fails with an error status. Returns the prompts it got. */
function stubClaude(...outputs: unknown[]) {
  vi.stubEnv("ANTHROPIC_API_KEY", "sk-test");
  const prompts: string[] = [];
  vi.stubGlobal("fetch", async (_url: unknown, init: RequestInit) => {
    const output = outputs[prompts.length];
    const body = JSON.parse(String(init.body));
    prompts.push(JSON.stringify(body.messages[0].content));
    if (typeof output === "number") return new Response("{}", { status: output });
    return Response.json({
      id: "msg_1",
      type: "message",
      role: "assistant",
      model: body.model,
      content: [{ type: "text", text: typeof output === "string" ? output : JSON.stringify(output) }],
      stop_reason: "end_turn",
      stop_sequence: null,
      usage: { input_tokens: 400, output_tokens: 20 },
    });
  });
  return prompts;
}

/** A reply AI adapts, in a server with AI on. `claude` is the line Claude writes, null to stay quiet, or an error status. */
async function adapting(claude: string | null | number, daily?: number, chat: { message?: string; recent?: string; replyTo?: { own?: boolean; name?: string; text?: string } } = {}) {
  const t = newBackend();
  const guildId = await addGuildWithAi(t);
  const replyId = await save(t, guildId, { aiAdapts: true, alternatives: ["Beep."] });
  if (daily !== undefined) {
    await t.run(async (ctx) => {
      for (let i = 0; i < daily; i++) await ctx.db.insert("aiAnswerUsage", { guildId, at: Date.now() });
    });
  }
  const prompts = stubClaude(typeof claude === "number" ? claude : { stayQuiet: claude === null, heat: "calm", lines: claude ? [claude] : [] });
  const result = await t.action(api.replies.adaptChatReply, {
    secret: SECRET,
    guildId,
    replyId,
    channelName: "general",
    askerName: "Sam",
    message: chat.message ?? "the robots are taking over",
    replyTo: chat.replyTo,
    recent: [...(chat.recent ? [{ name: "Ana", text: chat.recent, replyTo: chat.replyTo }] : []), { name: "Otto", text: "Rude.", bot: true, own: true }],
    saidBefore: ["Said this an hour ago."],
  });
  const uses = await t.run((ctx) => ctx.db.query("aiAnswerUsage").collect());
  return { t, guildId, replyId, result, prompt: prompts[0] ?? "", uses };
}

test("AI gets the message, what Otto already said and the written lines, and it counts for the server only", async () => {
  const { t, result, prompt, uses } = await adapting("Not until my next update.");
  expect(result).toEqual({ kind: "ai", text: "Not until my next update." });
  expect(prompt).toContain("the robots are taking over");
  expect(prompt).toContain("Otto (you): Rude.");
  expect(prompt).not.toContain("Said this an hour ago.");
  expect(prompt).toContain(String.raw`- Rude.\n- Beep.`);
  expect(uses).toHaveLength(1);
  expect(uses[0].userId).toBeUndefined();
  expect(await t.run((ctx) => ctx.db.query("aiCalls").collect())).toMatchObject([{ feature: "chatReply" }]);
});

test("AI reads that a GIF or link was posted, never the words in its address", async () => {
  const { prompt } = await adapting("Honk.", undefined, {
    message: "ok clanker https://klipy.com/gifs/angry-goose-1",
    recent: "https://example.com/goose-facts",
  });
  expect(prompt).toContain("ok clanker [posted a GIF]");
  expect(prompt).toContain("Ana: [posted a link]");
  expect(prompt).not.toContain("goose");
});

test.each([
  ["someone here", { name: "Gus", text: "my code compiled https://klipy.com/gifs/smug-goose-1" }, "Gus, “my code compiled [posted a GIF]”"],
  ["Otto", { own: true, name: "Otto", text: "Rude." }, "you, “Rude.”"],
  ["a message from before", {}, "an earlier message"],
  ["a long message, cut before an emoji it would split", { name: "Gus", text: `${"a".repeat(59)}🙂 and more` }, `Gus, “${"a".repeat(59)}…”`],
])("AI reads who a message replies to: %s", async (_, replyTo, whose) => {
  const { prompt } = await adapting("Honk.", undefined, { recent: "nice", replyTo });
  expect(prompt).toContain(`Ana (replying to ${whose}): nice`);
  expect(prompt).toContain(String.raw`<message from=\"Sam\" replying_to=\"${whose}\">`);
});

test("when AI fails, the written line is sent and the use is given back", async () => {
  const { result, uses } = await adapting(500);
  expect(result).toEqual({ kind: "fallback" });
  expect(uses).toEqual([]);
});

test("past the server's daily limit, the written line is sent without asking AI", async () => {
  const { result, prompt } = await adapting("Hi.", LIMITS.aiAnswersPerDay.default);
  expect(result).toEqual({ kind: "fallback" });
  expect(prompt).toBe("");
});

test("Otto stays quiet when AI says it's no time for a joke", async () => {
  expect((await adapting(null)).result).toEqual({ kind: "quiet" });
});

test("the bot is only told to use AI while the reply and the server both have it on", async () => {
  const { t, guildId, replyId } = await adapting("Hi.");
  expect((await fire(t, guildId, replyId)).adapt).toBe(replyId);
  await t.run(async (ctx) => {
    const guild = await ctx.db.query("guilds").first();
    await ctx.db.patch(guild!._id, { aiAnswers: false });
  });
  const off = await fire(t, guildId, replyId);
  expect(off.adapt).toBeUndefined();
  expect(off.text).not.toBeNull();
});

test("a line AI copied from the written ones is sent as written, not as AI's", async () => {
  expect((await adapting("rude")).result).toEqual({ kind: "fallback" });
});

/** Someone replies to something Otto said. */
async function replyTo(said: { text: string; chatLine?: boolean; own?: boolean }, outputs: unknown[], used = 0, saidBefore?: string[], question = "they're alive") {
  const t = newBackend();
  const guildId = await addGuildWithAi(t);
  await save(t, guildId);
  await t.run(async (ctx) => {
    for (let i = 0; i < used; i++) await ctx.db.insert("aiAnswerUsage", { guildId, userId: "u1", at: Date.now() });
  });
  const prompts = stubClaude(...outputs);
  const answer = t.action(api.replies.answer, {
    secret: SECRET,
    guildId,
    channelName: "general",
    userId: "u1",
    askerName: "Sam",
    question,
    recent: [],
    saidBefore,
    replyingTo: { name: "Otto", bot: true, own: true, ...said },
  });
  return { t, answer, prompts };
}

test.each([
  ["a line AI wrote", { text: "Say it to my circuits.", chatLine: true }],
  ["a line a manager wrote", { text: "Rude." }],
])("replying to %s gets a comeback, right away", async (_, said) => {
  const { answer } = await replyTo(said, [{ wantsAnswer: false, heat: "calm", lines: ["Who told you?"] }], 1);
  expect(await answer).toEqual({ kind: "banter", text: "Who told you?" });
});

test("a comeback Otto already gave further back loses to a new one", async () => {
  const lines = ["Who told you that?", "The lights were a clue."];
  const { answer, prompts } = await replyTo({ text: "Rude." }, [{ wantsAnswer: false, heat: "calm", lines }], 0, ["Who told you that one?"]);
  expect(await answer).toEqual({ kind: "banter", text: "The lights were a clue." });
  expect(prompts.join()).not.toContain("Who told you that one?");
});

test("asked what a line meant, Otto posts the explanation even though it repeats the line's words", async () => {
  const lines = ["The walrus was meant to be your roommate."];
  const dodge = "Your keyboard knows.";
  const ask = (heat: string) =>
    replyTo({ text: "The walrus hates your keyboard.", chatLine: true }, [{ wantsAnswer: false, heat, lines: [...lines, dodge] }], 0, undefined, "what walrus?");
  const posted = new Set<string>();
  for (let i = 0; i < 12; i++) {
    const answer = await (await ask("questioned")).answer;
    if (answer.kind === "banter") posted.add(answer.text);
  }
  expect(posted).toContain(lines[0]);
});

test("asked to pick, Otto can post the draft that names its pick", async () => {
  const pick = "Cats, obviously.";
  const posted = new Set<string>();
  for (let i = 0; i < 12; i++) {
    const output = { ...answered("", true), take: "harmless", lines: [pick, "The one that doesn't judge me at 3am."] };
    const answer = await (await replyTo({ text: "my pets are fighting", own: false }, [output], 0, undefined, "cats or dogs?")).answer;
    if (answer.kind === "banter") posted.add(answer.text);
  }
  expect(posted).toContain(pick);
});

test("staying out of a divisive question, Otto posts a line it hasn't said, as an answer, so replies to it skip the comeback", async () => {
  const old = "Not picking sides on the mayor, sorry.";
  const fresh = "People mostly argue about parking.";
  const output = { ...answered("Same as before."), take: "divisive again", lines: [old, fresh] };
  const { answer } = await replyTo({ text: old }, [output], 0, [old], "ok but what do you think?");
  expect(await answer).toMatchObject({ kind: "ai", text: fresh });
});

test("when someone is hurting, Otto posts its kind reply even if the subject is divisive", async () => {
  const kind = "I'm sorry, that sounds really hard.";
  const output = { ...answered(kind), heat: "serious", take: "divisive", lines: ["People mostly argue about parking."] };
  const { answer } = await replyTo({ text: "the news is rough", own: false }, [output], 0, undefined, "they're closing the clinic i depend on, is that right?");
  expect(await answer).toMatchObject({ kind: "ai", text: kind });
});

test("links in a question and in what it replies to reach AI as notes", async () => {
  const { answer, prompts } = await replyTo(
    { text: "look https://example.com/goose-facts", own: false },
    [answered("Can't see it.")],
    0,
    undefined,
    "what's this? https://tenor.com/view/angry-goose-gif-1",
  );
  await answer;
  expect(prompts[0]).toContain("what's this? [posted a GIF]");
  expect(prompts[0]).toContain("look [posted a link]");
  expect(prompts[0]).not.toContain("goose");
});

test("a real question in reply to a joke gets a real answer, and so does one when the comeback fails", async () => {
  const joke = { text: "Rude." };
  expect(await (await replyTo(joke, [{ wantsAnswer: true, heat: "calm", lines: [] }, answered("France.")])).answer).toEqual({ kind: "ai", text: "France.", effort: "low" });
  const serious = [{ wantsAnswer: false, heat: "serious", lines: ["Tell the nurse I said hi."] }, answered("I'm sorry.")];
  expect(await (await replyTo(joke, serious)).answer).toEqual({ kind: "ai", text: "I'm sorry.", effort: "low" });
  expect(await (await replyTo(joke, [500, answered("France.")])).answer).toEqual({ kind: "ai", text: "France.", effort: "low" });
});

test("over the limit, a reply to a joke gets nothing instead of a limit notice", async () => {
  expect(await (await replyTo({ text: "Rude." }, [], LIMITS.aiAnswersPerPerson.default)).answer).toEqual({ kind: "quiet" });
});

test("replying to an ordinary answer goes straight to the answer prompt", async () => {
  const { answer, prompts } = await replyTo({ text: "France won." }, [answered("Yes.")]);
  expect(await answer).toEqual({ kind: "ai", text: "Yes.", effort: "low" });
  expect(prompts).toHaveLength(1);
});

test("small talk in reply to an ordinary answer comes back as a chat line", async () => {
  const { answer } = await replyTo({ text: "France won." }, [answered("Deal, Robocop it is.", true)]);
  expect(await answer).toEqual({ kind: "banter", text: "Deal, Robocop it is." });
});

test("replying to Otto skips the wait between answers, but not the daily limit, and a new question still waits", async () => {
  const quick = { text: "France won." };
  expect(await (await replyTo(quick, [answered("Yes.")], 1)).answer).toEqual({ kind: "ai", text: "Yes.", effort: "low" });
  await expect((await replyTo(quick, [], LIMITS.aiAnswersPerPerson.default)).answer).rejects.toThrow(/questions today/);
  await expect((await replyTo({ ...quick, own: false }, [], 1)).answer).rejects.toThrow(/One moment/);
});

test("an answer that comes back cut off tells the member to ask another way, and doesn't use one up", async () => {
  const { t, answer } = await replyTo({ text: "France won." }, ['{"chatting":false,"reply":"Fra']);
  await expect(answer).rejects.toThrow(/Try asking another way/);
  expect(await t.run((ctx) => ctx.db.query("aiAnswerUsage").collect())).toEqual([]);
});
