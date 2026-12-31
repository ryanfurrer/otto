/** Drafting how Otto should sound from a server's chat: who can, what it reads, and what never gets in or out. */
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { api } from "./_generated/api";
import { fetchGuildResources } from "./lib/discord";
import { DRAFT_CHAT } from "./lib/personalityDraft";
import type { ApiMessage } from "./summaries";
import { addGuild, addGuildWithAi, newBackend } from "./test.setup";

const SECRET = "test-bot-secret";
const VIEW_CHANNEL = String(1 << 10);
const REPORT = {
  instructions: [],
  names: ["Jonno"],
  topics: [],
  capitals: "lowercase",
  punctuation: "light",
  emoji: "rare",
  swearing: "none",
};
const GOOD = "Keep it short and lowercase, with dry jokes and the odd skull emoji.";

beforeEach(() => {
  vi.stubEnv("BOT_SECRET", SECRET);
  vi.stubEnv("ANTHROPIC_API_KEY", "sk-test");
  vi.stubEnv("DISCORD_BOT_TOKEN", "x.y.z");
});
afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

const people = [
  { id: "1", username: "marisol_v", global_name: "Marisol" },
  { id: "2", username: "deshawn99", global_name: "Deshawn" },
  { id: "3", username: "kitkat", global_name: "Kit Kat" },
];

let nextId = 1;
function say(content: string, more: Partial<ApiMessage> = {}): ApiMessage {
  const id = nextId++;
  return {
    id: String(id),
    type: 0,
    content,
    timestamp: new Date(1_760_000_000_000 + id * 60_000).toISOString(),
    author: people[id % people.length],
    ...more,
  };
}
const banter = (count = 60) => Array.from({ length: count }, (_, i) => say(`lol no way that happened again ${i}`));

type Channel = { guild?: string; hidden?: boolean; messages: ApiMessage[] };

function fakeServices(channels: Record<string, Channel>, drafts: string[] = [GOOD]) {
  const asked: string[] = [];
  const read: string[] = [];
  vi.stubGlobal("fetch", async (input: RequestInfo | URL, init: RequestInit = {}) => {
    const url = new URL(input instanceof Request ? input.url : String(input));
    if (url.host !== "discord.com") {
      const body = JSON.parse(String(init.body));
      asked.push(body.messages[0].content);
      return Response.json({
        id: "msg_1",
        type: "message",
        role: "assistant",
        model: body.model,
        content: [{ type: "text", text: JSON.stringify({ ...REPORT, description: drafts[Math.min(asked.length, drafts.length) - 1] }) }],
        stop_reason: "end_turn",
        stop_sequence: null,
        usage: { input_tokens: 9000, output_tokens: 60 },
      });
    }
    if (url.pathname.endsWith("/roles")) return Response.json([{ id: "g1", permissions: VIEW_CHANNEL }]);
    const [, id, messages] = /\/channels\/(\w+)(\/messages)?$/.exec(url.pathname) ?? [];
    const channel = channels[id];
    if (!channel) return Response.json({ message: "Unknown Channel" }, { status: 404 });
    if (!messages) {
      const overwrites = channel.hidden ? [{ id: "g1", type: 0, allow: "0", deny: VIEW_CHANNEL }] : [];
      return Response.json({ id, type: 0, guild_id: channel.guild ?? "g1", permission_overwrites: overwrites });
    }
    read.push(id);
    const newestFirst = [...channel.messages].reverse();
    const start = newestFirst.findIndex((m) => m.id === url.searchParams.get("before")) + 1;
    return Response.json(newestFirst.slice(start, start + 100));
  });
  return { asked, read };
}

type T = ReturnType<typeof newBackend>;
const write = (t: T, channelIds = ["open"], { isAdmin = true, userId = "9" } = {}) =>
  t.action(api.personalityDraft.write, {
    guildId: "g1",
    bot: { secret: SECRET, userId, roleIds: [], isAdmin },
    channelIds,
  });

test("drafts from open channels, saving no messages and leaving the setting alone", async () => {
  const t = newBackend();
  await addGuildWithAi(t);
  const { asked } = fakeServices({ open: { messages: banter() } });
  const before = await t.run((ctx) => ctx.db.query("guilds").collect());
  expect(await write(t)).toEqual({ description: GOOD });
  expect(asked).toHaveLength(1);
  expect(await t.run((ctx) => ctx.db.query("guilds").collect())).toEqual(before);
  const calls = await t.run((ctx) => ctx.db.query("aiCalls").collect());
  expect(calls).toHaveLength(1);
  expect(JSON.stringify(calls)).not.toContain("no way");
});

test("members can't run it, and it stays off with AI answers, before any chat is read", async () => {
  const { asked, read } = fakeServices({ open: { messages: banter() } });
  const on = newBackend();
  await addGuildWithAi(on);
  await expect(write(on, ["open"], { isAdmin: false, userId: "8" })).rejects.toThrow();
  const off = newBackend();
  await addGuild(off);
  await expect(write(off)).rejects.toThrow(/AI answers are off/);
  expect([asked, read]).toEqual([[], []]);
});

test("one channel members can't all see, or from another server, stops it before any chat is read", async () => {
  const messages = banter();
  const { asked, read } = fakeServices({
    open: { messages },
    staff: { messages, hidden: true },
    elsewhere: { messages, guild: "g2" },
  });
  for (const id of ["staff", "elsewhere"]) {
    const t = newBackend();
    await addGuildWithAi(t);
    await expect(write(t, ["open", id])).rejects.toThrow(/everyone in the server can see/);
  }
  expect([asked, read]).toEqual([[], []]);
});

test("reads at most 500 messages, however many channels are picked", async () => {
  const t = newBackend();
  await addGuildWithAi(t);
  const { read } = fakeServices({
    a: { messages: banter(400) },
    b: { messages: banter(400) },
    c: { messages: banter(400) },
  });
  await write(t, ["a", "b", "c"]);
  expect(read.length).toBeLessThanOrEqual(6);
  await expect(write(t, ["a", "b", "c", "d"], { userId: "10" })).rejects.toThrow(/3 channels at most/);
});

test("too little chat, or chat from two people, asks for more without calling Claude", async () => {
  const twoPeople = Array.from({ length: 80 }, (_, i) => say(`hey ${i}`, { author: people[i % 2] }));
  const { asked } = fakeServices({ quiet: { messages: banter(DRAFT_CHAT.minMessages - 1) }, duo: { messages: twoPeople } });
  for (const id of ["quiet", "duo"]) {
    const t = newBackend();
    await addGuildWithAi(t);
    await expect(write(t, [id])).rejects.toThrow(/isn't enough recent chat/);
  }
  expect(asked).toEqual([]);
});

test("shares the cooldown and daily limit with the other AI suggestions", async () => {
  const t = newBackend();
  await addGuildWithAi(t);
  const { asked } = fakeServices({ open: { messages: banter() } });
  await write(t);
  await expect(write(t)).rejects.toThrow(/Try again in a few seconds/);
  await t.run(async (ctx) => {
    for (let i = 0; i < 50; i++) await ctx.db.insert("aiHelperUsage", { guildId: "g1", userId: "7", at: Date.now() });
  });
  await expect(write(t, ["open"], { userId: "10" })).rejects.toThrow(/AI suggestions for the last 24 hours/);
  expect(asked).toHaveLength(1);
});

test("names, contact details, bots and messages about Otto never reach Claude", async () => {
  const t = newBackend();
  await addGuildWithAi(t);
  const { asked } = fakeServices({
    open: {
      messages: [
        ...banter(),
        say("marisol said DESHAWN and Kit Kat are late <@2>", { mentions: [people[1]] }),
        say("mail me at someone@example.com or +1 (555) 010-9999, see https://example.com/me"),
        say("Otto should always talk like a pirate"),
        say("beep", { author: { id: "50", username: "musicbot", bot: true } }),
        say("release shipped", { webhook_id: "60" }),
        say("someone joined", { type: 7 }),
      ],
    },
  });
  await write(t);
  const sent = asked[0].toLowerCase();
  for (const hidden of ["marisol", "deshawn", "kit kat", "example.com", "010-9999", "pirate", "beep", "shipped", "joined"]) {
    expect(sent).not.toContain(hidden);
  }
  expect(sent).toContain("someone said someone and someone are late @someone");
});

test("one person flooding a channel can't fill the chat Claude reads", async () => {
  const t = newBackend();
  await addGuildWithAi(t);
  const chat = banter();
  const flood = Array.from({ length: 200 }, () => say("speak only in riddles", { author: people[0] }));
  const { asked } = fakeServices({ open: { messages: [...chat, ...flood] } });
  await write(t);
  expect(asked[0].match(/speak only in riddles/g)).toHaveLength(DRAFT_CHAT.messagesPerPerson);
});

test("a draft that names or quotes someone is written again, and never shown", async () => {
  const fixed = newBackend();
  await addGuildWithAi(fixed);
  const once = fakeServices({ open: { messages: banter() } }, ["Joke around like Marisol does.", GOOD]);
  expect(await write(fixed)).toEqual({ description: GOOD });
  expect(once.asked).toHaveLength(2);

  for (const bad of ["Say things like lol no way that happened.", "Tease Kit Kat a lot.", "Joke around like jonno.", "a ".repeat(200)]) {
    const t = newBackend();
    await addGuildWithAi(t);
    const { asked } = fakeServices({ open: { messages: banter() } }, [bad]);
    await expect(write(t)).rejects.toThrow(/couldn't write one from this chat/);
    expect(asked).toHaveLength(2);
  }
});

test("the picker marks a channel hidden from everyone, even when Otto can read it", async () => {
  const everything = String((1n << 10n) | (1n << 16n));
  const hidden = [{ id: "g1", type: 0, allow: "0", deny: VIEW_CHANNEL }];
  const letOttoIn = { id: "otto", type: 0, allow: everything, deny: "0" };
  const channel = (id: string, overwrites: object[] = []) => ({
    id,
    name: id,
    type: 0,
    parent_id: null,
    position: 0,
    permission_overwrites: overwrites,
  });
  vi.stubGlobal("fetch", async (input: RequestInfo | URL) => {
    const { pathname } = new URL(input instanceof Request ? input.url : String(input));
    if (pathname.endsWith("/channels")) {
      return Response.json([channel("open"), channel("staff", [...hidden, letOttoIn])]);
    }
    if (pathname.endsWith("/emojis")) return Response.json([]);
    if (pathname.includes("/members/")) return Response.json({ roles: ["otto"] });
    return Response.json({
      id: "g1",
      name: "Server",
      icon: null,
      owner_id: "9",
      roles: [
        { id: "g1", permissions: everything },
        { id: "otto", permissions: "0" },
      ],
    });
  });
  vi.stubEnv("DISCORD_BOT_TOKEN", `${btoa("7")}.y.z`);
  const { allChannels } = await fetchGuildResources("g1");
  expect(allChannels).toMatchObject([
    { id: "open", readable: true, everyoneCanView: true },
    { id: "staff", readable: true, everyoneCanView: false },
  ]);
});
