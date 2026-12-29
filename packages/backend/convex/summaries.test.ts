/**
 * Names in AI summaries: people show up as they're named in the server
 * (nickname, then display name, then username), both as authors and in
 * @mentions, with one member lookup per person.
 */
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { type ApiMessage, type ApiUser, serverNames, transcriptOf } from "./summaries";

beforeEach(() => vi.stubEnv("DISCORD_BOT_TOKEN", "test-token"));
afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

const ana: ApiUser = { id: "1", username: "ana_account", global_name: "Ana Global" };
const bo: ApiUser = { id: "2", username: "bo_account", global_name: null };
const cy: ApiUser = { id: "3", username: "cy_account", global_name: "Cy Global" };

function message(id: string, author: ApiUser, content: string, extra: Partial<ApiMessage> = {}): ApiMessage {
  return { id, type: 0, content, timestamp: "2026-12-17T15:00:00Z", author, ...extra };
}

/** Fake Discord with these server nicknames. Unknown members answer 404. Returns every path asked for. */
function fakeMembers(nicks: Record<string, string | null>) {
  const calls: string[] = [];
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: string) => {
      const path = url.replace("https://discord.com/api/v10", "");
      calls.push(path);
      const match = /^\/guilds\/g1\/members\/(\d+)$/.exec(path);
      if (!match) return new Response("not faked", { status: 500 });
      if (!(match[1] in nicks)) return new Response("Unknown Member", { status: 404 });
      return Response.json({ nick: nicks[match[1]], roles: [] });
    }),
  );
  return calls;
}

test("authors and mentions use server nicknames, then display names, then usernames", async () => {
  const calls = fakeMembers({ "1": "Ana Nick", "2": null });
  const messages = [
    message("10", ana, "hi <@2> and <@!3>", { mentions: [bo, cy] }),
    message("11", bo, "hey <@1>", { mentions: [ana], message_reference: { message_id: "10" } }),
    message("12", ana, "again"),
  ];
  const names = await serverNames("g1", messages);
  expect(transcriptOf(messages, names)).toBe(
    [
      "[1] Ana Nick: hi @bo_account and @Cy Global",
      "[2] bo_account: [replying to 1] hey @Ana Nick",
      "[3] Ana Nick: again",
    ].join("\n"),
  );
  // One lookup per person, however often they post or get mentioned.
  expect(calls.sort()).toEqual(["/guilds/g1/members/1", "/guilds/g1/members/2", "/guilds/g1/members/3"]);
});

test("webhook posts aren't looked up and keep their own name", async () => {
  const calls = fakeMembers({});
  const hook: ApiUser = { id: "99", username: "Release Bot", bot: true };
  const messages = [message("10", hook, "shipped", { webhook_id: "99" })];
  const names = await serverNames("g1", messages);
  expect(calls).toEqual([]);
  expect(transcriptOf(messages, names)).toBe("[1] Release Bot (bot): shipped");
});

test("a failed lookup falls back to the display name", async () => {
  vi.stubGlobal(
    "fetch",
    vi.fn(async () => new Response("Discord is down", { status: 503 })),
  );
  const messages = [message("10", ana, "hi")];
  expect(transcriptOf(messages, await serverNames("g1", messages))).toBe("[1] Ana Global: hi");
});

test("looks up at most 100 people per summary", async () => {
  const nicks = Object.fromEntries(Array.from({ length: 150 }, (_, i) => [String(1000 + i), `Nick ${i}`]));
  const calls = fakeMembers(nicks);
  const messages = Array.from({ length: 150 }, (_, i) =>
    message(String(i + 1), { id: String(1000 + i), username: `user${i}` }, "hi"),
  );
  const names = await serverNames("g1", messages);
  expect(calls).toHaveLength(100);
  expect(names.get("1000")).toBe("Nick 0");
  expect(transcriptOf(messages.slice(-1), names)).toBe("[1] user149: hi");
});
