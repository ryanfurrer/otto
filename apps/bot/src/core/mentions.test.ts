import type { Client, Message } from "discord.js";
import { beforeEach, expect, test, vi } from "vitest";
import { registerMentions } from "./mentions";

vi.mock("./convex", () => ({ recordUse: () => {} }));
vi.mock("./report", () => ({ reportError: () => {} }));

const command = vi.fn(async () => {});
const fallback = vi.fn(async () => {});
const chatReply = vi.fn(async () => true);

let hear: (message: Message) => Promise<void>;
registerMentions(
  { user: { id: "1" }, on: (_event: string, listener: typeof hear) => (hear = listener) } as unknown as Client,
  [
    {
      name: "test",
      mentions: [{ name: "help", pattern: /^help\b/, handle: command }],
      mentionFallback: fallback,
      chatReply,
    },
  ],
);

const say = (content: string) =>
  hear({
    content,
    author: { bot: false },
    inGuild: () => true,
    guild: { roles: { botRoleFor: () => null } },
  } as unknown as Message);

beforeEach(() => vi.clearAllMocks());

test("a message that isn't to Otto can only get an any-message reply", async () => {
  chatReply.mockResolvedValueOnce(false);
  await say("clanker");
  expect(chatReply).toHaveBeenCalledOnce();
  expect(fallback).not.toHaveBeenCalled();
});

test("Otto answers an @Otto message once: the any-message reply, or the usual answer when it doesn't fire", async () => {
  await say("<@1> you clanker");
  expect(fallback).not.toHaveBeenCalled();
  chatReply.mockResolvedValueOnce(false);
  await say("<@1> you clanker");
  expect(fallback).toHaveBeenCalledOnce();
});

test("a command beats an any-message reply", async () => {
  await say("<@1> help, clanker");
  expect(command).toHaveBeenCalledOnce();
  expect(chatReply).not.toHaveBeenCalled();
});
