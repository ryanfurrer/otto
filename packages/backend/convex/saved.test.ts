/**
 * The saved board keeps what it needs to show a message the way Discord does:
 * names for what it mentions and its file names, as they were when saved.
 */
import type { FunctionArgs } from "convex/server";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { api } from "./_generated/api";
import { addGuild, newBackend, signIn } from "./test.setup";

const SECRET = "test-bot-secret";

beforeEach(() => {
  vi.stubEnv("BOT_SECRET", SECRET);
});
afterEach(() => {
  vi.unstubAllEnvs();
});

type Backend = ReturnType<typeof newBackend>;
type SaveArgs = Partial<FunctionArgs<typeof api.saved.saveFromBot>>;

/** Save a message as the bot does when someone reacts 🔖. */
function save(t: Backend, extra: SaveArgs = {}) {
  return t.mutation(api.saved.saveFromBot, {
    secret: SECRET,
    guildId: "g1",
    channelId: "c1",
    channelName: "general",
    messageId: "m1",
    userId: "1000",
    author: { id: "2000", name: "Sam" },
    content: "hey <@3000>, see <#c2> and ping <@&r1>",
    attachments: 0,
    postedAt: 0,
    ...extra,
  });
}

async function listFor(as: Awaited<ReturnType<typeof signIn>>["as"]) {
  const page = await as.query(api.saved.list, { paginationOpts: { numItems: 10, cursor: null } });
  return page.page;
}

test("keeps mention names and file names, and lists them", async () => {
  const t = newBackend();
  await addGuild(t);
  const { as } = await signIn(t, { discordId: "1000" });

  expect(
    await save(t, {
      attachments: 2,
      files: [
        { name: "cat.png", kind: "image" },
        { name: "notes.pdf", kind: "file" },
      ],
      mentions: {
        users: [{ id: "3000", name: "Alex" }],
        channels: [{ id: "c2", name: "clips" }],
        roles: [{ id: "r1", name: "Mods", color: "#e67e22" }],
      },
    }),
  ).toEqual({ status: "saved" });

  const [item] = await listFor(as);
  expect(item.files).toEqual([
    { name: "cat.png", kind: "image" },
    { name: "notes.pdf", kind: "file" },
  ]);
  expect(item.mentions).toEqual({
    users: [{ id: "3000", name: "Alex" }],
    channels: [{ id: "c2", name: "clips" }],
    roles: [{ id: "r1", name: "Mods", color: "#e67e22" }],
  });
});

test("older saves without names list empty ones", async () => {
  const t = newBackend();
  await addGuild(t);
  const { as } = await signIn(t, { discordId: "1000" });
  await save(t);

  const [item] = await listFor(as);
  expect(item.files).toEqual([]);
  expect(item.mentions).toEqual({ users: [], channels: [], roles: [] });
});

test("caps how many names are kept and how long they are", async () => {
  const t = newBackend();
  await addGuild(t);
  const { as } = await signIn(t, { discordId: "1000" });
  const many = Array.from({ length: 80 }, (_, i) => ({ id: `${i}`, name: "x".repeat(300) }));
  await save(t, {
    attachments: 80,
    files: many.map((m) => ({ name: m.name, kind: "file" as const })),
    mentions: { users: many, channels: many, roles: many },
  });

  const [item] = await listFor(as);
  expect(item.files).toHaveLength(50);
  expect(item.files[0].name).toHaveLength(100);
  for (const list of [item.mentions.users, item.mentions.channels, item.mentions.roles]) {
    expect(list).toHaveLength(50);
    expect(list[0].name).toHaveLength(100);
  }
  // The count still says how many there really were.
  expect(item.attachments).toBe(80);
});

test("only the person who saved it sees the names", async () => {
  const t = newBackend();
  await addGuild(t);
  await save(t, { mentions: { users: [{ id: "3000", name: "Alex" }], channels: [], roles: [] } });
  const other = await signIn(t, { discordId: "4000" });
  expect(await listFor(other.as)).toEqual([]);
});

test("a wrong bot secret can't save", async () => {
  const t = newBackend();
  await addGuild(t);
  await expect(save(t, { secret: "nope" })).rejects.toThrow();
});
