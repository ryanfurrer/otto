/**
 * Phrase trackers with a pattern: saving one (checked for safety), phrases
 * and a pattern together, "Build with AI", and saved test messages.
 */
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { api } from "./_generated/api";
import { addTestMessages, MAX_TEST_MESSAGES, TEST_MESSAGE_MAX } from "./lib/trackerLists";
import { addGuild, newBackend } from "./test.setup";

const SECRET = "test-bot-secret";
beforeEach(() => vi.stubEnv("BOT_SECRET", SECRET));
afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

type Backend = ReturnType<typeof newBackend>;

/** A manager running a /tracker command. */
const bot = { secret: SECRET, userId: "manager", isAdmin: true, roleIds: [] };

const createPattern = (t: Backend, pattern: string, name = "Clanker") =>
  t.mutation(api.trackers.create, { guildId: "g1", bot, kind: "phrase", name, emoji: "🤖", pattern });

test("a tracker with only a pattern saves the pattern and no phrases", async () => {
  const t = newBackend();
  await addGuild(t);
  const tracker = await createPattern(t, "  \\bclank(a|er)s?\\b ");
  expect(tracker.pattern).toBe("\\bclank(a|er)s?\\b");
  expect(tracker.phrases).toEqual([]);
  expect(tracker.matchCase).toBe(false);

  const live = await t.query(api.trackers.liveForBot, { secret: SECRET });
  expect(live[0].trackers[0]).toMatchObject({ kind: "phrase", pattern: "\\bclank(a|er)s?\\b", phrases: [] });

  const log = await t.run((ctx) => ctx.db.query("auditLog").collect());
  expect(log.at(-1)?.details).toBe("🤖 Clanker (/\\bclank(a|er)s?\\b/)");
});

test("unsafe, broken and too-broad patterns are refused", async () => {
  const t = newBackend();
  await addGuild(t);
  await expect(createPattern(t, "(a+)+b")).rejects.toThrow(/repeat a group/);
  await expect(createPattern(t, ".*.*x")).rejects.toThrow(/only one open-ended repeat/);
  await expect(createPattern(t, "clank(")).rejects.toThrow(/isn't a valid pattern/);
  await expect(createPattern(t, "x?")).rejects.toThrow(/empty messages/);
  await expect(createPattern(t, "x".repeat(201))).rejects.toThrow(/up to 200/);
  expect(await t.run((ctx) => ctx.db.query("trackers").collect())).toHaveLength(0);
});

test("a tracker can have phrases and a pattern together", async () => {
  const t = newBackend();
  await addGuild(t);
  const made = await t.mutation(api.trackers.create, {
    guildId: "g1",
    bot,
    kind: "phrase",
    name: "Both",
    emoji: "🤖",
    phrases: ["clanker"],
    pattern: "\\bclanka\\b",
  });
  expect(made).toMatchObject({ phrases: ["clanker"], pattern: "\\bclanka\\b" });
  const live = await t.query(api.trackers.liveForBot, { secret: SECRET });
  expect(live[0].trackers[0]).toMatchObject({ phrases: ["clanker"], pattern: "\\bclanka\\b" });
  const log = await t.run((ctx) => ctx.db.query("auditLog").collect());
  expect(log.at(-1)?.details).toBe('🤖 Both ("clanker", /\\bclanka\\b/)');
});

test("a phrase tracker needs a phrase or a pattern", async () => {
  const t = newBackend();
  await addGuild(t);
  await expect(
    t.mutation(api.trackers.create, { guildId: "g1", bot, kind: "phrase", name: "Empty", emoji: "🤖", phrases: [] }),
  ).rejects.toThrow(/need a phrase or a pattern/);
  await expect(
    t.mutation(api.trackers.create, { guildId: "g1", bot, kind: "phrase", name: "Empty", emoji: "🤖", pattern: "  " }),
  ).rejects.toThrow(/need a phrase or a pattern/);

  // Removing the only thing it looks for is refused too.
  const onlyPhrases = await t.mutation(api.trackers.create, {
    guildId: "g1",
    bot,
    kind: "phrase",
    name: "Phrases",
    emoji: "🤖",
    phrases: ["ayo wtf"],
  });
  await expect(
    t.mutation(api.trackers.update, { guildId: "g1", bot, trackerId: onlyPhrases._id, phrases: [] }),
  ).rejects.toThrow(/need a phrase or a pattern/);
  const onlyPattern = await createPattern(t, "\\bbru+h\\b", "Bruh");
  await expect(
    t.mutation(api.trackers.update, { guildId: "g1", bot, trackerId: onlyPattern._id, pattern: "" }),
  ).rejects.toThrow(/need a phrase or a pattern/);
});

test("two trackers can't use the same pattern", async () => {
  const t = newBackend();
  await addGuild(t);
  await createPattern(t, "\\bbru+h\\b", "Bruh");
  await expect(createPattern(t, "\\bbru+h\\b", "Bruh 2")).rejects.toThrow(/Bruh.*already looks for that pattern/);
});

test("editing adds and removes the pattern and the phrases separately", async () => {
  const t = newBackend();
  await addGuild(t);
  const made = await t.mutation(api.trackers.create, {
    guildId: "g1",
    bot,
    kind: "phrase",
    name: "Clanker",
    emoji: "🤖",
    phrases: ["clanker", "clanka"],
  });
  expect(made.pattern).toBeNull();

  // Adding a pattern keeps the phrases.
  const withPattern = await t.mutation(api.trackers.update, {
    guildId: "g1",
    bot,
    trackerId: made._id,
    pattern: "\\bclank(a|er)s?\\b",
  });
  expect(withPattern).toMatchObject({ pattern: "\\bclank(a|er)s?\\b", phrases: ["clanker", "clanka"] });

  // An unsafe edit changes nothing.
  await expect(
    t.mutation(api.trackers.update, { guildId: "g1", bot, trackerId: made._id, pattern: "(\\w+)+$" }),
  ).rejects.toThrow(/repeat a group/);
  expect((await t.run((ctx) => ctx.db.get(made._id)))?.pattern).toBe("\\bclank(a|er)s?\\b");

  // Removing the phrases leaves only the pattern.
  const patternOnly = await t.mutation(api.trackers.update, { guildId: "g1", bot, trackerId: made._id, phrases: [] });
  expect(patternOnly).toMatchObject({ pattern: "\\bclank(a|er)s?\\b", phrases: [] });
  const stored = await t.run((ctx) => ctx.db.get(made._id));
  expect(stored?.phrase).toBeUndefined();
  expect(stored?.extraPhrases).toBeUndefined();

  // Phrases back, then the pattern removed.
  await t.mutation(api.trackers.update, { guildId: "g1", bot, trackerId: made._id, phrases: ["clanker"] });
  const back = await t.mutation(api.trackers.update, { guildId: "g1", bot, trackerId: made._id, pattern: "" });
  expect(back).toMatchObject({ pattern: null, phrases: ["clanker"] });

  const notes = (await t.run((ctx) => ctx.db.query("auditLog").collect())).map((row) => row.details);
  expect(notes).toContain("Clanker: pattern → /\\bclank(a|er)s?\\b/");
  expect(notes).toContain("Clanker: phrases removed");
  expect(notes).toContain('Clanker: phrase → "clanker"');
  expect(notes).toContain("Clanker: pattern removed");
});

test("changing match case checks the pattern again", async () => {
  const t = newBackend();
  await addGuild(t);
  // With case ignored, o+ can match the O after it, so this has two open-ended repeats.
  const made = await t.mutation(api.trackers.create, {
    guildId: "g1",
    bot,
    kind: "phrase",
    name: "Loud",
    emoji: "📢",
    pattern: "Xo+O.*",
    matchCase: true,
  });
  await expect(
    t.mutation(api.trackers.update, { guildId: "g1", bot, trackerId: made._id, matchCase: false }),
  ).rejects.toThrow(/only one open-ended repeat/);
  expect((await t.run((ctx) => ctx.db.get(made._id)))?.matchCase).toBe(true);
});

test("a phrase tracker's matched messages count once, whatever the bot matched", async () => {
  const t = newBackend();
  await addGuild(t);
  const tracker = await createPattern(t, "\\bclank(a|er)s?\\b");
  const result = await t.mutation(api.trackers.setPhraseMatches, {
    secret: SECRET,
    guildId: "g1",
    messageId: "m1",
    channelId: "c1",
    at: Date.UTC(2026, 11, 17),
    trackerIds: [tracker._id],
    author: { userId: "u1", username: "u1", displayName: "U1", avatarUrl: "" },
  });
  expect(result.counted).toEqual(["Clanker"]);
});

test("a pattern tracker and an emoji use tracker both count from the same message", async () => {
  const t = newBackend();
  await addGuild(t);
  const clanker = await createPattern(t, "\\bclank(a|er)s?\\b");
  await t.mutation(api.trackers.create, { guildId: "g1", bot, kind: "emojiUse", name: "Skull", emoji: "💀" });
  const live = await t.query(api.trackers.liveForBot, { secret: SECRET });
  expect(live[0].trackers).toEqual(
    expect.arrayContaining([
      expect.objectContaining({ name: "Clanker", kind: "phrase", pattern: "\\bclank(a|er)s?\\b" }),
      expect.objectContaining({ name: "Skull", kind: "emojiUse", emojis: ["💀"] }),
    ]),
  );

  const saw = (trackerIds: (typeof clanker._id)[], emojis: string[]) =>
    t.mutation(api.trackers.setPhraseMatches, {
      secret: SECRET,
      guildId: "g1",
      messageId: "m1",
      channelId: "c1",
      at: Date.UTC(2026, 11, 17),
      trackerIds,
      emojis,
      author: { userId: "u1", username: "u1", displayName: "U1", avatarUrl: "" },
    });
  // "that clanka 💀": the bot matched the pattern and the emoji.
  expect((await saw([clanker._id], ["💀"])).counted.sort()).toEqual(["Clanker", "Skull"]);
  const board = (tracker: string) =>
    t.query(api.leaderboards.get, { botSecret: SECRET, guildId: "g1", tracker, period: "all" });
  expect((await board("clanker")).entries).toMatchObject([{ userId: "u1", count: 1 }]);
  expect((await board("skull")).entries).toMatchObject([{ userId: "u1", count: 1 }]);

  // Edited to say neither: both are taken back.
  expect((await saw([], [])).removed).toBe(2);
  expect((await board("clanker")).entries).toEqual([]);
  expect((await board("skull")).entries).toEqual([]);
});

// ------------------------------------------------------------ Build with AI

/** Fake Claude: answers with `outputs` in turn, and keeps what it was asked. */
function fakeClaude(outputs: { pattern: string; matches: string[]; nonMatches: string[] }[]) {
  const requests: Record<string, unknown>[] = [];
  vi.stubGlobal("fetch", async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input instanceof Request ? input.url : input);
    if (!url.includes("anthropic.com")) throw new Error(`Unexpected fetch: ${url}`);
    const body = JSON.parse(String(init?.body ?? "{}"));
    requests.push(body);
    const output = outputs[Math.min(requests.length - 1, outputs.length - 1)];
    return new Response(
      JSON.stringify({
        id: `msg_${requests.length}`,
        type: "message",
        role: "assistant",
        model: body.model,
        content: [{ type: "text", text: JSON.stringify(output) }],
        stop_reason: "end_turn",
        stop_sequence: null,
        usage: { input_tokens: 300, output_tokens: 80 },
      }),
      { status: 200, headers: { "content-type": "application/json" } },
    );
  });
  return requests;
}

test("Build with AI returns a checked pattern and re-checked examples", async () => {
  const t = newBackend();
  await addGuild(t);
  vi.stubEnv("ANTHROPIC_API_KEY", "sk-test");
  const requests = fakeClaude([
    {
      pattern: "\\bclank(?:a|er)s?\\b",
      matches: ["you clanka", "clankers everywhere", "clank clank"],
      nonMatches: ["clankerific", "you clanka"],
    },
  ]);
  const built = await t.action(api.aiHelpers.trackerPattern, {
    guildId: "g1",
    bot,
    description: "clanker, clanka, and plurals",
    matchCase: false,
  });
  expect(built.pattern).toBe("\\bclank(?:a|er)s?\\b");
  // Each example once (a match first), with what the AI meant and what the pattern really does:
  // the AI said "clank clank" counts, but it doesn't.
  expect(built.examples).toEqual([
    { text: "you clanka", shouldCount: true, counts: true },
    { text: "clankers everywhere", shouldCount: true, counts: true },
    { text: "clank clank", shouldCount: true, counts: false },
    { text: "clankerific", shouldCount: false, counts: false },
  ]);
  expect(requests).toHaveLength(1);
  expect(requests[0]).toMatchObject({ model: "claude-haiku-5-5", output_config: { effort: "low" } });
  expect(requests[0]).not.toHaveProperty("temperature");
  expect(JSON.stringify(requests[0].messages)).toContain("clanker, clanka, and plurals");
  // It counts toward the server's AI suggestions.
  expect(await t.run((ctx) => ctx.db.query("aiHelperUsage").collect())).toHaveLength(1);
});

test("Build with AI tries once more when its pattern is refused", async () => {
  const t = newBackend();
  await addGuild(t);
  vi.stubEnv("ANTHROPIC_API_KEY", "sk-test");
  const requests = fakeClaude([
    { pattern: "(ha|he)+", matches: [], nonMatches: [] },
    { pattern: "\\bh[ae](?:h[ae])+\\b", matches: ["hahaha"], nonMatches: ["ha"] },
  ]);
  const built = await t.action(api.aiHelpers.trackerPattern, {
    guildId: "g1",
    bot,
    description: "laughing",
    matchCase: false,
  });
  expect(built.pattern).toBe("\\bh[ae](?:h[ae])+\\b");
  expect(requests).toHaveLength(2);
  expect(JSON.stringify(requests[1].messages)).toContain("was refused");
});

test("Build with AI gives up after two refused patterns", async () => {
  const t = newBackend();
  await addGuild(t);
  vi.stubEnv("ANTHROPIC_API_KEY", "sk-test");
  const requests = fakeClaude([{ pattern: ".*.*", matches: [], nonMatches: [] }]);
  await expect(
    t.action(api.aiHelpers.trackerPattern, { guildId: "g1", bot, description: "anything", matchCase: false }),
  ).rejects.toThrow(/couldn't make a pattern/);
  expect(requests).toHaveLength(2);
});

test("Build with AI needs Claude set up, a description, and stays within the limits", async () => {
  const t = newBackend();
  await addGuild(t);
  await expect(
    t.action(api.aiHelpers.trackerPattern, { guildId: "g1", bot, description: "clanker", matchCase: false }),
  ).rejects.toThrow(/aren't set up/);

  vi.stubEnv("ANTHROPIC_API_KEY", "sk-test");
  await expect(
    t.action(api.aiHelpers.trackerPattern, { guildId: "g1", bot, description: " ", matchCase: false }),
  ).rejects.toThrow(/Describe what to count/);

  fakeClaude([{ pattern: "\\bclanker\\b", matches: [], nonMatches: [] }]);
  await t.action(api.aiHelpers.trackerPattern, { guildId: "g1", bot, description: "clanker", matchCase: false });
  // The cooldown between AI suggestions applies here too.
  await expect(
    t.action(api.aiHelpers.trackerPattern, { guildId: "g1", bot, description: "clanker", matchCase: false }),
  ).rejects.toThrow(/Try again in a few seconds/);
});

// ------------------------------------------------------------ test messages

test("a phrase tracker saves test messages, tidied and without repeats", async () => {
  const t = newBackend();
  await addGuild(t);
  const made = await t.mutation(api.trackers.create, {
    guildId: "g1",
    bot,
    kind: "phrase",
    name: "Clanker",
    emoji: "🤖",
    pattern: "\\bclank(a|er)s?\\b",
    testMessages: [
      { text: "  you   clanka ", shouldCount: true },
      { text: "you clanka", shouldCount: false },
      { text: " ", shouldCount: true },
      { text: "clankerific", shouldCount: false },
    ],
  });
  expect(made.testMessages).toEqual([
    { text: "you clanka", shouldCount: true },
    { text: "clankerific", shouldCount: false },
  ]);

  // Editing replaces the whole list; an empty one removes them all.
  const edited = await t.mutation(api.trackers.update, {
    guildId: "g1",
    bot,
    trackerId: made._id,
    testMessages: [{ text: "clankers", shouldCount: true }],
  });
  expect(edited.testMessages).toEqual([{ text: "clankers", shouldCount: true }]);
  const cleared = await t.mutation(api.trackers.update, { guildId: "g1", bot, trackerId: made._id, testMessages: [] });
  expect(cleared.testMessages).toEqual([]);
  expect((await t.run((ctx) => ctx.db.get(made._id)))?.testMessages).toBeUndefined();

  const notes = (await t.run((ctx) => ctx.db.query("auditLog").collect())).map((row) => row.details);
  expect(notes).toContain("Clanker: test messages → 1");
  expect(notes).toContain("Clanker: test messages → 0");
});

test("test messages have a cap and a length limit", async () => {
  const t = newBackend();
  await addGuild(t);
  const made = await createPattern(t, "\\bbru+h\\b", "Bruh");
  const many = Array.from({ length: MAX_TEST_MESSAGES + 1 }, (_, i) => ({ text: `bruh ${i}`, shouldCount: true }));
  await expect(
    t.mutation(api.trackers.update, { guildId: "g1", bot, trackerId: made._id, testMessages: many }),
  ).rejects.toThrow(/up to 20 test messages/);
  await expect(
    t.mutation(api.trackers.update, {
      guildId: "g1",
      bot,
      trackerId: made._id,
      testMessages: [{ text: "b".repeat(TEST_MESSAGE_MAX + 1), shouldCount: false }],
    }),
  ).rejects.toThrow(/up to 200 characters/);
  // Exactly the cap is fine.
  const full = await t.mutation(api.trackers.update, {
    guildId: "g1",
    bot,
    trackerId: made._id,
    testMessages: many.slice(0, MAX_TEST_MESSAGES),
  });
  expect(full.testMessages).toHaveLength(MAX_TEST_MESSAGES);
});

test("adding test messages skips repeats and stops at the cap", () => {
  const start = [{ text: "bruh", shouldCount: true }];
  const once = addTestMessages(start, [
    { text: " bruh ", shouldCount: false },
    { text: "bruuuh", shouldCount: true },
    { text: "brush", shouldCount: false },
    { text: "", shouldCount: true },
    { text: "x".repeat(TEST_MESSAGE_MAX + 1), shouldCount: true },
  ]);
  expect(once).toEqual({
    list: [
      { text: "bruh", shouldCount: true },
      { text: "bruuuh", shouldCount: true },
      { text: "brush", shouldCount: false },
    ],
    added: 2,
    skipped: 0,
  });
  // The original list isn't changed.
  expect(start).toHaveLength(1);

  const almostFull = Array.from({ length: MAX_TEST_MESSAGES - 1 }, (_, i) => ({ text: `m${i}`, shouldCount: true }));
  const filled = addTestMessages(almostFull, [
    { text: "one more", shouldCount: true },
    { text: "too many", shouldCount: false },
    { text: "m0", shouldCount: true },
  ]);
  expect(filled.list).toHaveLength(MAX_TEST_MESSAGES);
  expect(filled.list.at(-1)).toEqual({ text: "one more", shouldCount: true });
  expect(filled).toMatchObject({ added: 1, skipped: 1 });
});

test("reaction trackers don't keep test messages", async () => {
  const t = newBackend();
  await addGuild(t);
  const made = await t.mutation(api.trackers.create, {
    guildId: "g1",
    bot,
    name: "Kudos",
    emojis: ["🙌"],
    testMessages: [{ text: "hi", shouldCount: true }],
  });
  expect(made.testMessages).toEqual([]);
});
