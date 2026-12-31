import { PermissionFlagsBits, PermissionsBitField, type Message } from "discord.js";
import { beforeEach, expect, test, vi } from "vitest";
import { help } from "./index";
import type { HelpInfo } from "./message";

const query = vi.hoisted(() => vi.fn());
vi.mock("../../core/env", () => ({
  env: { dashboardUrl: "https://otto.test" },
}));
vi.mock("../../core/convex", () => ({
  api: { help: { forGuild: "help" } },
  convex: () => ({ query }),
  secret: () => "secret",
  memberAuth: (member: { isAdmin: boolean }) => ({
    secret: "secret",
    userId: "u1",
    isAdmin: member.isAdmin,
    roleIds: [],
  }),
  recordUse: () => {},
  errorMessage: () => "Something went wrong",
}));

const tracker = (key: string): HelpInfo["trackers"][number] => ({
  key,
  name: key,
  description: "",
  kind: "reaction",
  emojiDisplay: "👏",
  emojis: ["👏"],
  phrases: [],
  pattern: null,
  restricted: false,
});

let server: Partial<HelpInfo>;
beforeEach(() => {
  server = {};
  query.mockReset().mockImplementation(async (_query, { member }: { member?: { isAdmin: boolean } }) => ({
    name: "Demo",
    trackers: [tracker("kudos")],
    matchups: [],
    alertCount: 2,
    summaries: true,
    personalActions: true,
    scheduledSummaries: 1,
    leaderboardVisibility: "public",
    ...server,
    canManage: member?.isAdmin ?? false,
  }));
});

const guild = {
  id: "g1",
  client: { application: { commands: { cache: new Map() } } },
  commands: { cache: { find: () => undefined } },
};
Object.assign(guild.client.application.commands.cache, {
  find: () => undefined,
});

type Posted = {
  content?: string;
  embeds?: { data: { title: string; description: string } }[];
  components?: {
    components: { data: { label: string; custom_id: string } }[];
  }[];
};

async function ask({ admin }: { admin: boolean }) {
  const posted: Posted[] = [];
  await help.mentions![0]!.handle(
    {
      guild,
      guildId: "g1",
      member: { isAdmin: admin },
      channel: {
        guild: { members: { me: {} } },
        isThread: () => false,
        permissionsFor: () => new PermissionsBitField(PermissionFlagsBits.SendMessages),
      },
      reply: async (message: Posted) => posted.push(message),
    } as unknown as Message<true>,
    /help/.exec("help")!,
  );
  const [message] = posted;
  return {
    text: message!.embeds![0]!.data.description,
    rows: message!.components!.map((row) => row.components.map((b) => b.data)),
  };
}

async function press(customId: string, { admin }: { admin: boolean }) {
  const replies: (Posted & { flags?: number })[] = [];
  const interaction = {
    isButton: () => true,
    inCachedGuild: () => true,
    customId,
    guild,
    guildId: "g1",
    member: { isAdmin: admin },
    reply: async (reply: Posted) => replies.push(reply),
  };
  await help.events![0]!.handle(interaction);
  return replies;
}

test("the admin button only shows when an admin asked, and only opens for an admin", async () => {
  const labels = async (admin: boolean) => (await ask({ admin })).rows.flat().map((b) => b.label);
  expect(await labels(false)).not.toContain("For server admins");
  expect(await labels(true)).toContain("For server admins");

  const [refused] = await press("help:admins", { admin: false });
  expect(refused!.embeds).toBeUndefined();
  expect(refused!.content).toBe("Only this server's admins can see that.");
  const [opened] = await press("help:admins", { admin: true });
  expect(opened!.embeds![0]!.data.description).toContain("/setup");
});

test("every button in the message opens its topic, privately", async () => {
  const { rows } = await ask({ admin: true });
  expect(Math.max(...rows.map((row) => row.length))).toBeLessThanOrEqual(5);
  for (const button of rows.flat()) {
    const [reply] = await press(button.custom_id, { admin: true });
    expect(reply!.embeds![0]!.data.title).toBe(button.label);
    expect(reply!.flags).toBe(64);
  }
});

test("a server that turned things off isn't told about them, even from an old message's button", async () => {
  server = { trackers: [], summaries: false, personalActions: false };
  const { text, rows } = await ask({ admin: false });
  expect(text).toBe("**Get a reminder:** `/remind me`");
  expect(rows.flat().map((b) => b.label)).toEqual(["Reminders", "More"]);
  expect((await press("help:summaries", { admin: false }))[0]!.content).toBe("This server doesn't use that anymore.");
});

test("other features' buttons are left alone", async () => {
  expect(await press("reminder:show:1", { admin: true })).toEqual([]);
  expect(query).not.toHaveBeenCalled();
});

test("matchups are listed with their command under Trackers", async () => {
  server = {
    matchups: [{ key: "karma", name: "Karma", emojiDisplay: "⚖️", first: "🙌 Kudos", second: "🚩 Penalties" }],
  };
  expect((await ask({ admin: false })).text).toContain("`/kudos` `/karma`");
  const [reply] = await press("help:trackers", { admin: false });
  expect(reply!.embeds![0]!.data.description).toContain("⚖️ **Karma** is 🙌 Kudos vs 🚩 Penalties. `/karma`");
});
