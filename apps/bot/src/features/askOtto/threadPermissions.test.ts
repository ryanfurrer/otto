import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { PermissionFlagsBits } from "discord.js";
import { NO_THREADS, threadPermissionProblem } from "./threadPermissions";

beforeEach(() => vi.stubEnv("DISCORD_CLIENT_ID", "1234"));
afterEach(() => vi.unstubAllEnvs());

const { ViewChannel, SendMessages, CreatePublicThreads, SendMessagesInThreads, Administrator } = PermissionFlagsBits;
const BOTH = CreatePublicThreads | SendMessagesInThreads;
const BASICS = ViewChannel | SendMessages;

const problem = (role: bigint | undefined, inChannel: bigint | undefined) =>
  threadPermissionProblem({ guildId: "555", channel: "<#777>", role, inChannel });

/** The "Update permissions" button, if the reply has one. */
const buttons = (reply: object | undefined) => (reply as { components?: unknown[] } | undefined)?.components;

test("nothing is wrong when Otto can open threads in the channel", () => {
  expect(problem(BASICS | BOTH, BASICS | BOTH)).toBeUndefined();
});

test("a role without the permissions gets the button and who can approve it", () => {
  const reply = problem(BASICS, BASICS) as { content: string };
  expect(reply.content).toBe(`${NO_THREADS} Someone with Manage Server can update Otto's permissions.`);
  expect(buttons(reply)).toHaveLength(1);
});

test("a role missing only one of the two still gets the button", () => {
  const role = BASICS | CreatePublicThreads;
  expect(buttons(problem(role, role))).toHaveLength(1);
});

test("a channel that blocks it gets no button, and says which settings to change", () => {
  const reply = problem(BASICS | BOTH, BASICS) as { content: string };
  expect(buttons(reply)).toBeUndefined();
  expect(reply.content).toBe(
    "This channel's settings stop Otto from starting a thread. Open <#777>'s settings, go to Permissions, and allow Otto's role to Create Public Threads and Send Messages in Threads.",
  );
});

test("a channel that blocks only one names only that one", () => {
  const reply = problem(BASICS | BOTH, BASICS | CreatePublicThreads) as { content: string };
  expect(buttons(reply)).toBeUndefined();
  expect(reply.content).toBe(
    "This channel's settings stop Otto from starting a thread. Open <#777>'s settings, go to Permissions, and allow Otto's role to Send Messages in Threads.",
  );
});

test("a channel setting that grants what the role lacks is fine", () => {
  expect(problem(BASICS, BASICS | BOTH)).toBeUndefined();
});

test("a role that lacks one permission gets the button even if a channel blocks another", () => {
  const reply = problem(BASICS | CreatePublicThreads, BASICS);
  expect(buttons(reply)).toHaveLength(1);
});

test("Administrator has every permission", () => {
  expect(problem(Administrator, Administrator)).toBeUndefined();
  // Discord.js hands out every bit for an administrator, but the flag alone is enough here.
  expect(problem(Administrator, 0n | Administrator)).toBeUndefined();
});

test("when Otto can't tell, it's the role reply, as it always was", () => {
  expect(buttons(problem(undefined, undefined))).toHaveLength(1);
  expect(buttons(problem(BASICS | BOTH, undefined))).toHaveLength(1);
  expect(buttons(problem(undefined, BASICS | BOTH))).toHaveLength(1);
});

test("the replies don't use the dot separator", () => {
  expect((problem(BASICS | BOTH, BASICS) as { content: string }).content).not.toContain("·");
  expect((problem(BASICS, BASICS) as { content: string }).content).not.toContain("·");
});
