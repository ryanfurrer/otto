import { PermissionFlagsBits, PermissionsBitField, type Message } from "discord.js";
import { beforeEach, expect, test, vi } from "vitest";
import { feedback } from "../feedback";
import { reminders } from "../reminders";
import { help } from "./index";

const action = vi.hoisted(() => vi.fn());
const mutation = vi.hoisted(() => vi.fn());
const live = vi.hoisted(() => ({ update: (_guilds: unknown) => {} }));
vi.mock("../../core/env", () => ({ env: {} }));
vi.mock("../../core/convex", () => ({
  api: {
    replies: { answer: "answer", memberRepliesForBot: "live", fireMemberReply: "fire" },
    reminders: { create: "remind" },
    feedback: { submitFromBot: "feedback" },
  },
  convex: () => ({ action, mutation }),
  convexLive: () => ({ onUpdate: (_q: unknown, _a: unknown, update: typeof live.update) => (live.update = update) }),
  secret: () => "secret",
  recordUse: () => {},
  errorMessage: () => "Something went wrong",
}));
vi.mock("../../core/members", () => ({ authorName: () => "Sam", loadMembers: async () => {} }));
vi.mock("../../core/ratings", () => ({ makeRateable: () => {}, ratingRows: async () => [] }));

const { ViewChannel, ReadMessageHistory, SendMessages, SendMessagesInThreads } = PermissionFlagsBits;
const READ = ViewChannel | ReadMessageHistory;

beforeEach(() => {
  action.mockReset().mockResolvedValue({ kind: "saved", text: "Be kind." });
  mutation.mockReset().mockResolvedValue({ text: "Hi Sam." });
});

function heard(permissions: bigint, { thread = false } = {}) {
  const posted: string[] = [];
  const message = {
    id: "9",
    guildId: "g1",
    client: { user: { id: "otto" } },
    author: { id: "u1", bot: false },
    content: "rules?",
    cleanContent: "@Otto rules?",
    attachments: new Map(),
    embeds: [],
    guild: { channels: { cache: new Map() } },
    channel: {
      id: "c1",
      name: "news",
      guild: { members: { me: {} } },
      isThread: () => thread,
      permissionsFor: () => new PermissionsBitField(permissions),
      sendTyping: async () => {},
      messages: { fetch: async () => new Map() },
    },
    reply: async ({ content }: { content: string }) => posted.push(content),
  };
  return { message: message as unknown as Message<true>, posted };
}

test("where Otto can't post, a question to it uses no answer", async () => {
  for (const [permissions, thread] of [
    [READ, false],
    [READ | SendMessages, true],
  ] as const) {
    const { message, posted } = heard(permissions, { thread });
    await help.mentionFallback!(message, "rules?", "mention");
    expect(posted).toEqual([]);
  }
  expect(action).not.toHaveBeenCalled();
});

test("where Otto can post, a question to it is answered", async () => {
  for (const [permissions, thread] of [
    [READ | SendMessages, false],
    [READ | SendMessagesInThreads, true],
  ] as const) {
    const { message, posted } = heard(permissions, { thread });
    await help.mentionFallback!(message, "rules?", "mention");
    expect(posted).toEqual(["Be kind."]);
  }
});

test("a member reply isn't used up where Otto can't post it", async () => {
  await help.mentionMemberReply!(heard(READ).message, "hello");
  live.update([
    { guildId: "g1", replies: [{ id: "r1", triggers: ["hello"], enabled: true, members: [{ userId: "u1", name: "Sam" }] }] },
  ]);
  const blocked = heard(READ);
  expect(await help.mentionMemberReply!(blocked.message, "hello")).toBe(false);
  expect(mutation).not.toHaveBeenCalled();

  const open = heard(READ | SendMessages);
  expect(await help.mentionMemberReply!(open.message, "hello")).toBe(true);
  expect(open.posted).toEqual(["Hi Sam."]);
});

test.each([
  ["remind me in 2 hours to stretch", reminders, "remind"],
  ["bug: the leaderboard is empty", feedback, "feedback"],
])("where Otto can't post, \"%s\" is still saved, without a confirmation", async (text, feature, saved) => {
  const command = feature.mentions!.find((c) => c.pattern.test(text))!;
  const { message, posted } = heard(READ);
  await command.handle(message, command.pattern.exec(text)!);
  expect(mutation).toHaveBeenCalledWith(saved, expect.anything());
  expect(posted).toEqual([]);
});
