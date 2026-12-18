/**
 * The saved board keeps what it needs to show a message the way Discord does:
 * names for what it mentions and its file names, as they were when saved.
 */
import type { FunctionArgs } from "convex/server";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { api, internal } from "./_generated/api";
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

// ------------------------------------------------------------ search

async function searchFor(as: Awaited<ReturnType<typeof signIn>>["as"], search: string, guildId?: string) {
  const page = await as.query(api.saved.list, { search, guildId, paginationOpts: { numItems: 10, cursor: null } });
  return page.page.map((item) => item.messageId).sort();
}

/** Two servers, and three saves for person 1000 plus one for person 4000. */
async function searchSetup() {
  const t = newBackend();
  await addGuild(t, "g1");
  await addGuild(t, "g2");
  await t.run(async (ctx) => {
    const g2 = await ctx.db
      .query("guilds")
      .withIndex("by_guildId", (q) => q.eq("guildId", "g2"))
      .unique();
    await ctx.db.patch(g2!._id, { name: "Pixel Pals" });
  });
  await save(t, { messageId: "m1", content: "the pancake recipe", author: { id: "2000", name: "Sam" } });
  await save(t, { messageId: "m2", content: "raid tonight", author: { id: "2001", name: "Jordan" } });
  await save(t, {
    messageId: "m3",
    guildId: "g2",
    channelName: "art",
    content: "new sketch",
    author: { id: "2000", name: "Sam" },
  });
  await save(t, { messageId: "m4", userId: "4000", content: "pancake party" });
  return t;
}

test("search finds saves by their text, author, server or channel", async () => {
  const t = await searchSetup();
  const { as } = await signIn(t, { discordId: "1000" });

  expect(await searchFor(as, "pancake")).toEqual(["m1"]);
  expect(await searchFor(as, "jordan")).toEqual(["m2"]);
  expect(await searchFor(as, "Sam")).toEqual(["m1", "m3"]);
  expect(await searchFor(as, "pixel pals")).toEqual(["m3"]);
  expect(await searchFor(as, "art")).toEqual(["m3"]);
  // The last word matches as a prefix, so results come as you type.
  expect(await searchFor(as, "panc")).toEqual(["m1"]);
  expect(await searchFor(as, "nothing like this")).toEqual([]);
});

test("search only finds the signed-in person's own saves", async () => {
  const t = await searchSetup();
  const other = await signIn(t, { discordId: "4000" });
  expect(await searchFor(other.as, "pancake")).toEqual(["m4"]);
  expect(await searchFor(other.as, "sketch")).toEqual([]);
});

test("search keeps to the chosen server", async () => {
  const t = await searchSetup();
  const { as } = await signIn(t, { discordId: "1000" });
  expect(await searchFor(as, "sam", "g1")).toEqual(["m1"]);
  expect(await searchFor(as, "sam", "g2")).toEqual(["m3"]);
});

test("a blank search lists everything, newest first", async () => {
  const t = await searchSetup();
  const { as } = await signIn(t, { discordId: "1000" });
  const page = await as.query(api.saved.list, { search: "   ", paginationOpts: { numItems: 10, cursor: null } });
  expect(page.page.map((item) => item.messageId)).toEqual(["m3", "m2", "m1"]);
});

test("search needs sign-in", async () => {
  const t = await searchSetup();
  await expect(
    t.query(api.saved.list, { search: "pancake", paginationOpts: { numItems: 10, cursor: null } }),
  ).rejects.toThrow();
});

test("fillSearchText makes older saves searchable, and picks up renamed servers", async () => {
  const t = newBackend();
  await addGuild(t);
  // A save from before search: no searchText.
  await t.run((ctx) =>
    ctx.db.insert("savedMessages", {
      userId: "1000",
      guildId: "g1",
      channelId: "c1",
      channelName: "general",
      messageId: "old",
      authorId: "2000",
      authorName: "Sam",
      content: "an old waffle note",
      attachments: 1,
      files: [{ name: "menu.pdf", kind: "file" }],
      mentions: { users: [{ id: "3000", name: "Alex" }], channels: [], roles: [] },
      embeds: [{ title: "Breakfast ideas" }],
      postedAt: 0,
      savedAt: 0,
    }),
  );
  const { as } = await signIn(t, { discordId: "1000" });
  expect(await searchFor(as, "waffle")).toEqual([]);

  expect(await t.mutation(internal.saved.fillSearchText, {})).toEqual({ updated: 1, done: true });
  for (const term of ["waffle", "sam", "test server", "general", "menu", "alex", "breakfast"]) {
    expect(await searchFor(as, term)).toEqual(["old"]);
  }

  // Nothing changed: nothing to write.
  expect(await t.mutation(internal.saved.fillSearchText, {})).toEqual({ updated: 0, done: true });

  await t.run(async (ctx) => {
    const guild = await ctx.db.query("guilds").first();
    await ctx.db.patch(guild!._id, { name: "Brunch Club" });
  });
  expect(await t.mutation(internal.saved.fillSearchText, {})).toEqual({ updated: 1, done: true });
  expect(await searchFor(as, "brunch")).toEqual(["old"]);
});

test("fillSearchText works through many saves in batches", async () => {
  vi.useFakeTimers();
  try {
    const t = newBackend();
    await addGuild(t);
    await t.run(async (ctx) => {
      for (let i = 0; i < 450; i++) {
        await ctx.db.insert("savedMessages", {
          userId: "1000",
          guildId: "g1",
          channelId: "c1",
          messageId: `m${i}`,
          authorId: "2000",
          authorName: "Sam",
          content: `note ${i}`,
          attachments: 0,
          postedAt: i,
          savedAt: i,
        });
      }
    });
    expect(await t.mutation(internal.saved.fillSearchText, {})).toEqual({ updated: 200, done: false });
    await t.finishAllScheduledFunctions(vi.runAllTimers);
    const missing = await t.run(async (ctx) =>
      (await ctx.db.query("savedMessages").collect()).filter((row) => row.searchText === undefined),
    );
    expect(missing).toEqual([]);
  } finally {
    vi.useRealTimers();
  }
});

/** The bot reports a server's name and icon, as it does on GuildUpdate. */
function syncGuild(t: Backend, guildId: string, name: string, iconUrl?: string) {
  return t.mutation(api.guilds.syncFromBot, { secret: SECRET, guild: { guildId, name, iconUrl } });
}

async function searchTextOf(t: Backend, messageId: string) {
  return await t.run(async (ctx) => {
    const rows = await ctx.db.query("savedMessages").collect();
    return rows.find((row) => row.messageId === messageId)?.searchText;
  });
}

test("a server rename updates search for that server's saves only", async () => {
  vi.useFakeTimers();
  try {
    const t = await searchSetup();
    const { as } = await signIn(t, { discordId: "1000" });
    const otherServer = await searchTextOf(t, "m3");

    await syncGuild(t, "g1", "Brunch Club");
    await t.finishAllScheduledFunctions(vi.runAllTimers);

    expect(await searchFor(as, "brunch")).toEqual(["m1", "m2"]);
    expect(await searchFor(as, "test server")).toEqual([]);
    // Someone else's save from the same server is updated too.
    expect(await searchTextOf(t, "m4")).toContain("Brunch Club");
    // The other server's saves are untouched.
    expect(await searchTextOf(t, "m3")).toBe(otherServer);
    expect(await searchFor(as, "pixel")).toEqual(["m3"]);
  } finally {
    vi.useRealTimers();
  }
});

test("a server update without a new name schedules no rewrite", async () => {
  const t = await searchSetup();
  await syncGuild(t, "g1", "Test Server", "https://cdn.example/icon.png");
  const scheduled = await t.run((ctx) => ctx.db.system.query("_scheduled_functions").collect());
  expect(scheduled.map((job) => job.name)).not.toContain("saved:fillGuildSearchText");
  expect(await searchTextOf(t, "m1")).toContain("Test Server");
});

test("fillGuildSearchText works through a big server in batches", async () => {
  vi.useFakeTimers();
  try {
    const t = newBackend();
    await addGuild(t, "g1");
    await addGuild(t, "g2");
    await t.run(async (ctx) => {
      for (let i = 0; i < 450; i++) {
        await ctx.db.insert("savedMessages", {
          userId: "1000",
          guildId: i % 10 === 0 ? "g2" : "g1",
          channelId: "c1",
          messageId: `m${i}`,
          authorId: "2000",
          authorName: "Sam",
          content: `note ${i}`,
          attachments: 0,
          postedAt: i,
          savedAt: i,
          searchText: `note ${i}\nSam\nTest Server`,
        });
      }
      const g1 = await ctx.db
        .query("guilds")
        .withIndex("by_guildId", (q) => q.eq("guildId", "g1"))
        .unique();
      await ctx.db.patch(g1!._id, { name: "Brunch Club" });
    });

    expect(await t.mutation(internal.saved.fillGuildSearchText, { guildId: "g1" })).toEqual({
      updated: 200,
      done: false,
    });
    await t.finishAllScheduledFunctions(vi.runAllTimers);

    const rows = await t.run((ctx) => ctx.db.query("savedMessages").collect());
    const g1 = rows.filter((row) => row.guildId === "g1");
    const g2 = rows.filter((row) => row.guildId === "g2");
    expect(g1).toHaveLength(405);
    expect(g1.every((row) => row.searchText?.includes("Brunch Club"))).toBe(true);
    expect(g2).toHaveLength(45);
    expect(g2.every((row) => row.searchText?.endsWith("Test Server"))).toBe(true);
  } finally {
    vi.useRealTimers();
  }
});
