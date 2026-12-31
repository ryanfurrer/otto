import type { Message } from "discord.js";
import { beforeEach, expect, test, vi } from "vitest";
import { ANSWER_LABEL } from "@repo/backend/convex/lib/aiLabel";
import { answerMention } from "./answer";

const action = vi.hoisted(() => vi.fn());
vi.mock("../../core/convex", () => ({
  api: { replies: { answer: "answer" } },
  convex: () => ({ action }),
  secret: () => "secret",
  errorMessage: () => "Something went wrong",
}));
vi.mock("../../core/members", () => ({
  authorName: (message: Message) => message.author.username,
  loadMembers: async () => {},
}));
vi.mock("../../core/ratings", () => ({ makeRateable: () => {}, ratingRows: async () => [] }));

const fetch = vi.fn();
beforeEach(() => {
  action.mockReset();
  fetch.mockReset().mockResolvedValue(new Map());
});

type Said = { from: string; text: string; bot?: boolean; picture?: string; minutesAgo?: number };

const said = ({ from, text, bot = false, picture, minutesAgo = 0 }: Said) => ({
  client: { user: { id: "otto" } },
  author: { id: from, username: from, bot },
  cleanContent: text,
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

test("Otto's own chat lines from further back go along apart from the chat, and nobody else's do", async () => {
  action.mockResolvedValue({ kind: "banter", text: "Hey you." });
  const chat = Array.from({ length: 10 }, (_, i) => ({ from: "Ana", text: `message ${i}`, minutesAgo: i }));
  const older = [
    chatLine("Hi! Good to see you.", 12),
    { from: "Ana", text: "a private thought", minutesAgo: 13 },
    { from: "otto", bot: true, text: `Kudos counts reactions.\n-# ${ANSWER_LABEL}`, minutesAgo: 14 },
    chatLine("Morning!", 600),
  ];
  await mention(null, [...chat, ...older]);
  const sent = action.mock.lastCall![1];
  expect(sent.recent.map((line: { text: string }) => line.text)).toEqual(chat.map((line) => line.text).reverse());
  expect(sent.saidBefore).toEqual(["Hi! Good to see you.", "Morning!"]);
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
