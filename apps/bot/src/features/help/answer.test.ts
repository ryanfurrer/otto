import { EventEmitter } from "node:events";
import { Events, MessageReferenceType, type Message } from "discord.js";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { ANSWER_LABEL } from "@repo/backend/convex/lib/aiLabel";
import { answerMention } from "./answer";

const action = vi.hoisted(() => vi.fn());
const getsAiAnswer = vi.hoisted(() => vi.fn());
const makeRateable = vi.hoisted(() => vi.fn());
const rows = vi.hoisted(() => ({ on: false }));
vi.mock("../../core/convex", () => ({
  api: { replies: { answer: "answer", getsAiAnswer: "getsAiAnswer" } },
  convex: () => ({ action, query: getsAiAnswer }),
  secret: () => "secret",
  errorMessage: () => "Something went wrong",
}));
vi.mock("../../core/members", () => ({
  authorName: (message: Message) => message.author.username,
  loadMembers: async () => {},
}));
vi.mock("../../core/ratings", () => ({ makeRateable, ratingRows: async () => (rows.on ? [{}] : []) }));

const fetch = vi.fn();
beforeEach(() => {
  action.mockReset();
  getsAiAnswer.mockReset().mockResolvedValue(true);
  makeRateable.mockReset();
  rows.on = false;
  fetch.mockReset().mockResolvedValue(new Map());
});

type Said = {
  from: string;
  text: string;
  id?: string;
  /** The message it replies to, and who wrote that one. */
  replyTo?: { id: string; from: string; type?: MessageReferenceType };
  bot?: boolean;
  picture?: string;
  minutesAgo?: number;
};

const said = ({ from, text, id, replyTo, bot = false, picture, minutesAgo = 0 }: Said) => ({
  id,
  reference: replyTo ? { messageId: replyTo.id, type: replyTo.type ?? MessageReferenceType.Default } : null,
  mentions: { repliedUser: replyTo ? { id: replyTo.from } : null },
  client: { user: { id: "otto" } },
  author: { id: from, username: from, bot },
  content: text,
  cleanContent: text,
  flags: { has: () => false },
  createdTimestamp: Date.now() - minutesAgo * 60_000,
  attachments: new Map(
    picture ? [["1", { contentType: "image/png", proxyURL: picture, width: 800, height: 600 }]] : [],
  ),
  embeds: [],
});

/** Mention Otto, in reply to `original` if there is one, with `before` already in the channel, newest first. Returns what Otto posted. */
async function mention(original: Said | null, before: Said[] = [], picture?: string) {
  const posted: string[] = [];
  if (before.length) fetch.mockResolvedValue(new Map(before.map((line, i) => [String(i), said(line)])));
  const message = {
    ...said({ from: "Sam", text: "@Otto what's this?", picture }),
    id: "9",
    guildId: "g1",
    guild: { channels: { cache: new Map() } },
    reference: original && { messageId: "1" },
    fetchReference: async () => original && said(original),
    channel: {
      id: "c1",
      name: "general",
      isThread: () => false,
      sendTyping: async () => {},
      messages: { fetch },
    },
    reply: async ({ content }: { content: string }) => posted.push(content),
  };
  await answerMention(message as unknown as Message<true>, "what's this?");
  return posted;
}

test("a picture with no words still goes along with the question, and the answer says AI wrote it", async () => {
  action.mockResolvedValue({ kind: "ai", text: "A cat." });
  const picture = "https://media.discordapp.net/attachments/1/2/cat.png";
  expect(await mention({ from: "Ana", text: "", picture })).toEqual([`A cat.\n-# ${ANSWER_LABEL}`]);
  expect(action.mock.calls[0]![1]).toMatchObject({
    replyingTo: { name: "Ana", text: "" },
    replyingToImages: [{ url: picture, width: 800, height: 600 }],
  });
});

test("a picture on the question itself goes along, without a reply", async () => {
  action.mockResolvedValue({ kind: "ai", text: "A cat." });
  const picture = "https://media.discordapp.net/attachments/1/2/cat.png";
  await mention(null, [], picture);
  const sent = action.mock.calls[0]![1];
  expect(sent).toMatchObject({ questionImages: [{ url: picture, width: 800, height: 600 }] });
  expect(sent).not.toHaveProperty("replyingTo");
});

test("Claude never reads its own label back from the channel", async () => {
  action.mockResolvedValue({ kind: "ai", text: "Yes." });
  const earlier = { from: "Otto", text: `It's a cat.\n-# ${ANSWER_LABEL}`, bot: true };
  await mention(earlier, [earlier]);
  expect(JSON.stringify(action.mock.calls[0]![1])).not.toContain(ANSWER_LABEL);
});

test("a saved reply isn't labelled as AI", async () => {
  action.mockResolvedValue({ kind: "saved", text: "Be kind.", name: "Rules" });
  expect(await mention({ from: "Ana", text: "rules?" })).toEqual(["Be kind."]);
});

test("a comeback to a joke gets the short label, so replying to it stays a joke", async () => {
  action.mockResolvedValue({ kind: "banter", text: "Who told you?" });
  const [first] = await mention({ from: "otto", bot: true, text: "Say it to my circuits.\n-# Written by AI" });
  expect(first).toBe("Who told you?\n-# Written by AI");
  expect(action.mock.lastCall?.[1].replyingTo).toEqual({
    name: "otto",
    text: "Say it to my circuits.",
    bot: true,
    own: true,
    chatLine: true,
  });
});

const chatLine = (text: string, minutesAgo: number) => ({ from: "otto", bot: true, text: `${text}\n-# Written by AI`, minutesAgo });

test("what AI wrote for Otto further back goes along apart from the chat, and nothing else does", async () => {
  action.mockResolvedValue({ kind: "banter", text: "Hey you." });
  const chat = Array.from({ length: 10 }, (_, i) => ({ from: "Ana", text: `message ${i}`, minutesAgo: i }));
  const older = [
    chatLine("Hi! Good to see you.", 12),
    { from: "Ana", text: "a private thought", minutesAgo: 13 },
    { from: "otto", bot: true, text: `Kudos counts reactions.\n-# ${ANSWER_LABEL}`, minutesAgo: 14 },
    { from: "otto", bot: true, text: "Ana hit 100 kudos!", minutesAgo: 15 },
    chatLine("Morning!", 600),
  ];
  await mention(null, [...chat, ...older]);
  const sent = action.mock.lastCall![1];
  expect(sent.recent.map((line: { text: string }) => line.text)).toEqual(chat.map((line) => line.text).reverse());
  expect(sent.saidBefore).toEqual(["Hi! Good to see you.", "Kudos counts reactions.", "Morning!"]);
  expect(JSON.stringify(sent)).not.toContain("a private thought");
  expect(fetch).toHaveBeenCalledTimes(1);
});

test("in a quiet channel, old chat stays out but Otto still knows what it said", async () => {
  action.mockResolvedValue({ kind: "banter", text: "Hey you." });
  await mention(null, [chatLine("Hi! Good to see you.", 45), { from: "Ana", text: "gone home", minutesAgo: 50 }]);
  expect(action.mock.lastCall![1]).toMatchObject({ recent: [], saidBefore: ["Hi! Good to see you."] });
});

test("Otto still answers when Discord won't say what came before", async () => {
  action.mockResolvedValue({ kind: "banter", text: "Hey you." });
  fetch.mockRejectedValue(new Error("Missing Access"));
  expect(await mention(null)).toEqual(["Hey you.\n-# Written by AI"]);
});

test("Claude is told who each message replies to", async () => {
  action.mockResolvedValue({ kind: "ai", text: "Yes." });
  const replying = (id: string, from: string, type?: MessageReferenceType) => ({ id, from, type });
  await mention(null, [
    { id: "5", from: "Ana", text: "look at this", replyTo: replying("1", "Sam", MessageReferenceType.Forward) },
    { id: "4", from: "Kai", text: "same", replyTo: replying("old", "Lee") },
    { id: "3", from: "Lee", text: "rude", replyTo: replying("old", "otto") },
    { id: "2", from: "Ana", text: "no way", replyTo: replying("1", "Sam") },
    { id: "1", from: "Sam", text: "we won" },
  ]);
  const sent = action.mock.lastCall![1].recent as { name: string; replyTo?: unknown }[];
  expect(sent.map(({ name, replyTo }) => [name, replyTo])).toEqual([
    ["Sam", undefined],
    ["Ana", { name: "Sam", text: "we won" }],
    ["Lee", { own: true }],
    ["Kai", {}],
    ["Ana", undefined],
  ]);
});

const GIF = "https://klipy.com/gifs/angry-goose-1";
const preview = {
  data: {
    type: "gifv",
    thumbnail: { url: "https://static.klipy.com/a.webp", proxy_url: "https://images-ext-1.discordapp.net/external/a/a.webp", width: 480, height: 270 },
  },
};

/** Ask about a GIF whose preview isn't there yet. `client` is where Discord's updates arrive. */
function askAboutGif(text: string, minutesAgo = 0) {
  const client = Object.assign(new EventEmitter(), { user: { id: "otto" } });
  const message = {
    ...said({ from: "Sam", text, minutesAgo }),
    client,
    id: "9",
    guildId: "g1",
    guild: { channels: { cache: new Map() } },
    reference: null,
    channel: { id: "c1", name: "general", isThread: () => false, sendTyping: async () => {}, messages: { fetch } },
    reply: async () => {},
  } as unknown as Message<true>;
  action.mockResolvedValue({ kind: "banter", text: "Honk." });
  return { client, answered: answerMention(message, text) };
}

afterEach(() => vi.useRealTimers());

test("a GIF whose preview loads after the message still goes along", async () => {
  vi.useFakeTimers();
  const { client, answered } = askAboutGif(`what's this ${GIF}`);
  await vi.advanceTimersByTimeAsync(1000);
  client.emit(Events.MessageUpdate, null, { id: "another message", embeds: [preview] });
  expect(action).not.toHaveBeenCalled();
  client.emit(Events.MessageUpdate, null, { id: "9", embeds: [preview], attachments: new Map() });
  await answered;
  expect(action.mock.calls[0]![1].questionImages).toEqual([{ url: preview.data.thumbnail.proxy_url, width: 480, height: 270, gif: true }]);
  expect(client.listenerCount(Events.MessageUpdate)).toBe(0);
});

test("a GIF that never gets a preview holds the answer up for five seconds at most", async () => {
  vi.useFakeTimers();
  const { client, answered } = askAboutGif(`what's this ${GIF}`);
  await vi.advanceTimersByTimeAsync(5000);
  await answered;
  expect(action.mock.calls[0]![1].questionImages).toEqual([]);
  expect(client.listenerCount(Events.MessageUpdate)).toBe(0);
});

test("an answer's rating is told the effort it was written with", async () => {
  rows.on = true;
  action.mockResolvedValue({ kind: "ai", text: "A goose.", effort: "medium" });
  await mention(null);
  expect(makeRateable).toHaveBeenCalledWith(expect.anything(), "ai answer", "medium");
});

test("nothing waits for a GIF's preview when no AI answer will look at it, or the message is old", async () => {
  vi.useFakeTimers();
  getsAiAnswer.mockResolvedValue(false);
  const { client, answered } = askAboutGif(`rules ${GIF}`);
  await answered;
  expect(client.listenerCount(Events.MessageUpdate)).toBe(0);
  getsAiAnswer.mockResolvedValue(true);
  await askAboutGif(`what's this ${GIF}`, 60).answered;
  expect(action).toHaveBeenCalledTimes(2);
});

test("other links, and a GIF link Discord won't preview, don't hold the answer up", async () => {
  vi.useFakeTimers();
  for (const text of ["is this right https://example.com/a", `what's this <${GIF}>`]) await askAboutGif(text).answered;
  expect(action).toHaveBeenCalledTimes(2);
});
