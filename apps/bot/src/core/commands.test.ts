import { SlashCommandBuilder, type Client } from "discord.js";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { CommandRegistry } from "./commands";
import type { SlashCommand } from "./types";

vi.mock("./env", () => ({ env: {} }));

const kudos: SlashCommand = {
  data: new SlashCommandBuilder().setName("kudos").setDescription("Kudos leaderboard"),
  execute: async () => {},
};

async function startRegistry() {
  const register = vi.fn(async (_commands: { name: string }[], _guildId?: string) => {});
  const client = {
    application: { commands: { set: register } },
    guilds: { cache: new Map([["1", { name: "One" }], ["2", { name: "Two" }]]) },
  } as unknown as Client<true>;
  let set!: (byGuild: Map<string, SlashCommand[]>) => void;
  const registry = new CommandRegistry([{ name: "trackers", guildCommands: { start: (_client, given) => void (set = given) } }]);
  await registry.start(client);
  const registered = async () => {
    register.mockClear();
    await vi.runAllTimersAsync();
    return Object.fromEntries(register.mock.calls.map(([commands, guildId]) => [guildId, commands.map((c) => c.name)]));
  };
  return { set, registered };
}

beforeEach(() => {
  vi.useFakeTimers();
  vi.spyOn(console, "log").mockImplementation(() => {});
});
afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

test("servers keep the commands Discord has until their real list arrives", async () => {
  const { set, registered } = await startRegistry();
  expect(await registered()).toEqual({});

  set(new Map([["1", [kudos]]]));
  expect(await registered()).toEqual({ 1: ["kudos"], 2: [] });
});

test("a server that's no longer active loses its commands, and others aren't registered again", async () => {
  const { set, registered } = await startRegistry();
  set(new Map([["1", [kudos]], ["2", [kudos]]]));
  await registered();

  set(new Map([["1", [kudos]]]));
  expect(await registered()).toEqual({ 2: [] });
});
