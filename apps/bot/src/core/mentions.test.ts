import type { Client, Message } from "discord.js";
import { beforeEach, expect, test, vi } from "vitest";
import { registerMentions } from "./mentions";

vi.mock("./env", () => ({ env: {} }));
vi.mock("./convex", () => ({ recordUse: () => {} }));
vi.mock("./report", () => ({ reportError: () => {} }));

const command = vi.fn(async () => {});
const lasting = vi.fn(async () => {});
const fallback = vi.fn(async () => {});
const chatReply = vi.fn(async () => true);

let hear: (message: Message) => Promise<void>;
registerMentions(
  { user: { id: "1" }, on: (_event: string, listener: typeof hear) => (hear = listener) } as unknown as Client,
  [
    {
      name: "test",
      mentions: [
        { name: "help", pattern: /^help\b/, handle: command },
        { name: "remind", pattern: /^remind\b/, worksWithoutReplying: true, handle: lasting },
      ],
      mentionFallback: fallback,
      chatReply,
    },
  ],
);

const say = (content: string, { canPost = true } = {}) =>
  hear({
    content,
    author: { bot: false },
    inGuild: () => true,
    guild: { roles: { botRoleFor: () => null } },
    channel: {
      guild: { members: { me: {} } },
      isThread: () => false,
      permissionsFor: () => ({ has: () => canPost }),
    },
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

test("where Otto can't post, only commands that do more than reply run", async () => {
  await say("<@1> help", { canPost: false });
  expect(command).not.toHaveBeenCalled();
  await say("<@1> remind me in 2 hours", { canPost: false });
  expect(lasting).toHaveBeenCalledOnce();
});
