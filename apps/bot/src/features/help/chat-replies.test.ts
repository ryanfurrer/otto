import { MessageType, type Message } from "discord.js";
import { beforeEach, expect, test, vi } from "vitest";
import { chatReply, watchChatReplies } from "./chat-replies";

const mutation = vi.hoisted(() => vi.fn());
const action = vi.hoisted(() => vi.fn());
const live = vi.hoisted(() => ({ update: (_guilds: unknown) => {} }));
vi.mock("../../core/convex", () => ({
  api: { replies: { chatRepliesForBot: "live", fireChatReply: "fire", adaptChatReply: "adapt" } },
  convex: () => ({ mutation, action }),
  convexLive: () => ({ onUpdate: (_q: unknown, _a: unknown, update: typeof live.update) => (live.update = update) }),
  secret: () => "secret",
}));
vi.mock("./answer", () => ({ chatContext: async () => ({}) }));
vi.mock("../../core/report", () => ({ reportError: () => {} }));

watchChatReplies();

beforeEach(() => {
  mutation.mockReset().mockResolvedValue({ text: "Rude.", resting: [] });
  live.update([{ guildId: "g1", replies: [{ id: "r1", triggers: ["clanker"], enabled: true, anyMessage: true }] }]);
});

/** Someone says `text`. Returns whether Otto answered and what it posted. */
async function say(text: string, { bot = false, allowed = true } = {}) {
  const posted: string[] = [];
  const message = {
    content: text,
    author: { id: "u1", bot },
    type: MessageType.Default,
    guildId: "g1",
    channel: {
      id: "c1",
      guild: { members: { me: {} } },
      sendTyping: async () => {},
      isThread: () => false,
      permissionsFor: () => ({ has: () => allowed }),
    },
    reply: async ({ content }: { content: string }) => posted.push(content),
  };
  return { answered: await chatReply(message as unknown as Message<true>), posted };
}

test("a phrase in any message gets the reply, and the message text stays in the bot", async () => {
  expect(await say("what a clanker")).toEqual({ answered: true, posted: ["Rude."] });
  expect(mutation).toHaveBeenCalledWith("fire", { secret: "secret", guildId: "g1", replyIds: ["r1"] });
});

test("messages it can't answer cost no request", async () => {
  await say("good morning");
  await say("clanker", { bot: true });
  await say("https://klipy.com/gifs/clanker-robot-1");
  await say("<https://tenor.com/view/angry-clanker-gif-22> lol");
  await say("clanker", { allowed: false });
  expect(mutation).not.toHaveBeenCalled();
});

test("while a reply rests the bot stops asking, until the rest ends or a manager edits", async () => {
  const until = Date.now() + 60_000;
  mutation.mockResolvedValue({ text: null, resting: [{ id: "r1", until }] });
  expect((await say("clanker")).answered).toBe(false);
  await say("clanker");
  expect(mutation).toHaveBeenCalledTimes(1);

  vi.spyOn(Date, "now").mockReturnValue(until);
  await say("clanker");
  expect(mutation).toHaveBeenCalledTimes(2);
  vi.restoreAllMocks();
});

test("a reply AI adapts says so, falls back to the written line, and can stay quiet", async () => {
  mutation.mockResolvedValue({ text: "Rude.", adapt: "r1", resting: [] });
  action.mockResolvedValueOnce({ kind: "ai", text: "Not until my next update." });
  expect((await say("clanker")).posted).toEqual(["Not until my next update.\n-# Written by AI"]);
  action.mockResolvedValueOnce({ kind: "fallback" });
  expect((await say("clanker")).posted).toEqual(["Rude."]);
  action.mockRejectedValueOnce(new Error("offline"));
  expect((await say("clanker")).posted).toEqual(["Rude."]);
  action.mockResolvedValueOnce({ kind: "quiet" });
  expect((await say("clanker")).posted).toEqual([]);
});
