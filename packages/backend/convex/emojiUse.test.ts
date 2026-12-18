/**
 * Emoji use trackers: who uses an emoji most. A message counts once for its
 * author, however many times it uses the emoji. Reactions count only when the
 * tracker says so, once per message, for the person who reacted.
 */
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { api, internal } from "./_generated/api";
import type { Id } from "./_generated/dataModel";
import { emojisInText, trackerEmojisIn } from "./lib/emojiText";
import { addGuild, newBackend } from "./test.setup";

const SECRET = "test-bot-secret";
beforeEach(() => vi.stubEnv("BOT_SECRET", SECRET));
afterEach(() => {
  vi.unstubAllEnvs();
  vi.useRealTimers();
});

type Backend = ReturnType<typeof newBackend>;

const admin = { secret: SECRET, userId: "42", isAdmin: true, roleIds: [] };

const SKULL_ID = "123456789012345678";

async function createSkull(t: Backend, guildId: string, fields: { countReactions?: boolean } = {}) {
  return await t.mutation(api.trackers.create, {
    guildId,
    bot: admin,
    kind: "emojiUse",
    name: "Skull",
    emojis: ["💀", `<:skull2:${SKULL_ID}>`],
    ...fields,
  });
}

const author = (userId: string) => ({ userId, username: userId, displayName: userId });

/** The bot saw a message using these emoji (or none: edited away, or deleted). */
const sawMessage = (
  t: Backend,
  guildId: string,
  emojis: string[] | undefined,
  { messageId = "m1", by = "sam" as string | null } = {},
) =>
  t.mutation(api.trackers.setPhraseMatches, {
    secret: SECRET,
    guildId,
    messageId,
    channelId: "c1",
    at: Date.UTC(2026, 11, 16, 18),
    trackerIds: [],
    emojis,
    ...(by ? { author: author(by) } : {}),
  });

const react = (t: Backend, guildId: string, emoji: string, reactorId: string, messageId = "m1") =>
  t.mutation(api.trackers.recordReaction, {
    secret: SECRET,
    guildId,
    emoji,
    messageId,
    channelId: "c1",
    reactor: { userId: reactorId, isAdmin: false, roleIds: [] },
    targetId: "sam",
    profiles: [],
  });

const unreact = (t: Backend, guildId: string, emoji: string, reactorId: string, messageId = "m1") =>
  t.mutation(api.trackers.removeReaction, { secret: SECRET, guildId, emoji, messageId, reactorId });

const allTime = (t: Backend, trackerId: Id<"trackers">, userId: string) =>
  t.run((ctx) =>
    ctx.db
      .query("trackerTotals")
      .withIndex("by_board_user", (q) =>
        q.eq("trackerId", trackerId).eq("period", "all").eq("bucket", "all").eq("userId", userId),
      )
      .unique(),
  );

describe("finding emoji in text", () => {
  test("unicode emoji, without skin tones or variation selectors, each once", () => {
    expect(emojisInText("lol 💀💀 that's wild 🙌🏽 ❤️")).toEqual(["💀", "🙌", "❤"]);
  });

  test("server emoji by id, and not their names", () => {
    expect(emojisInText(`dead <:skull2:${SKULL_ID}> <a:party:987654321098765432>`)).toEqual([
      SKULL_ID,
      "987654321098765432",
    ]);
  });

  test("flags and joined emoji stay whole", () => {
    expect(emojisInText("🇺🇸 👨‍👩‍👧")).toEqual(["🇺🇸", "👨‍👩‍👧"]);
  });

  test("plain text has none", () => {
    expect(emojisInText("no emoji here :skull: 123")).toEqual([]);
  });

  test("only the tracker's emoji", () => {
    expect(trackerEmojisIn("💀 🙌 💀", ["💀", "😭"])).toEqual(["💀"]);
  });
});

test("creating one: its emoji list, and reactions off by default", async () => {
  const t = newBackend();
  const guildId = await addGuild(t);
  const skull = await createSkull(t, guildId);
  expect(skull).toMatchObject({ kind: "emojiUse", countReactions: true, access: "everyone" });
  expect(skull.emojis.map((e) => e.emoji)).toEqual(["💀", SKULL_ID]);
});

test("it can share an emoji with a reaction tracker, but not with another emoji use tracker", async () => {
  const t = newBackend();
  const guildId = await addGuild(t);
  await t.mutation(api.trackers.create, { guildId, bot: admin, name: "Dead", emojis: ["💀"] });
  await createSkull(t, guildId);
  await expect(
    t.mutation(api.trackers.create, { guildId, bot: admin, kind: "emojiUse", name: "Skull 2", emojis: ["💀"] }),
  ).rejects.toThrow(/already used by .*Skull/);
});

test("the bot is told which emoji to look for", async () => {
  const t = newBackend();
  const guildId = await addGuild(t);
  await createSkull(t, guildId);
  const live = await t.query(api.trackers.liveForBot, { secret: SECRET });
  expect(live[0].trackers[0]).toMatchObject({ kind: "emojiUse", emojis: ["💀", SKULL_ID] });
});

test("a message counts once for its author, with which emoji it used", async () => {
  const t = newBackend();
  const guildId = await addGuild(t);
  const skull = await createSkull(t, guildId);
  const result = await sawMessage(t, guildId, ["💀", SKULL_ID, "🙌"]);
  expect(result.counted).toEqual(["Skull"]);
  const row = await allTime(t, skull._id, "sam");
  expect(row?.count).toBe(1);
  expect(row?.emojis).toEqual(expect.arrayContaining([{ emoji: "💀", count: 1 }, { emoji: SKULL_ID, count: 1 }]));
  // Seeing the same message again (an edit that keeps the emoji) doesn't count it twice.
  await sawMessage(t, guildId, ["💀", SKULL_ID]);
  expect((await allTime(t, skull._id, "sam"))?.count).toBe(1);
});

test("editing to other emoji of the tracker keeps the count and fixes the breakdown", async () => {
  const t = newBackend();
  const guildId = await addGuild(t);
  const skull = await createSkull(t, guildId);
  await sawMessage(t, guildId, ["💀"]);
  await sawMessage(t, guildId, [SKULL_ID]);
  const row = await allTime(t, skull._id, "sam");
  expect(row?.count).toBe(1);
  expect(row?.emojis).toEqual([{ emoji: SKULL_ID, count: 1 }]);
});

test("editing the emoji out, or deleting the message, uncounts it", async () => {
  const t = newBackend();
  const guildId = await addGuild(t);
  const skull = await createSkull(t, guildId);
  await sawMessage(t, guildId, ["💀"]);
  await sawMessage(t, guildId, []);
  expect(await allTime(t, skull._id, "sam")).toBeNull();

  await sawMessage(t, guildId, ["💀"], { messageId: "m2" });
  // A delete: the bot doesn't know who wrote it.
  await sawMessage(t, guildId, [], { messageId: "m2", by: null });
  expect(await allTime(t, skull._id, "sam")).toBeNull();
});

test("an older bot that doesn't send emoji leaves emoji use trackers alone", async () => {
  const t = newBackend();
  const guildId = await addGuild(t);
  const skull = await createSkull(t, guildId);
  await sawMessage(t, guildId, ["💀"]);
  await sawMessage(t, guildId, undefined);
  expect((await allTime(t, skull._id, "sam"))?.count).toBe(1);
});

test("reactions don't count when the tracker turns them off", async () => {
  const t = newBackend();
  const guildId = await addGuild(t);
  const skull = await createSkull(t, guildId, { countReactions: false });
  await react(t, guildId, "💀", "maya");
  expect(await allTime(t, skull._id, "maya")).toBeNull();
});

test("counting reactions: a point for the reactor, once per message, and not on their own message", async () => {
  const t = newBackend();
  const guildId = await addGuild(t);
  const skull = await createSkull(t, guildId, { countReactions: true });
  await sawMessage(t, guildId, ["💀"]);
  await react(t, guildId, "💀", "maya");
  await react(t, guildId, SKULL_ID, "maya");
  // Sam reacting to their own message adds nothing: its text already counted.
  await react(t, guildId, "💀", "sam");
  const maya = await allTime(t, skull._id, "maya");
  expect(maya?.count).toBe(1);
  expect(maya?.emojis).toEqual(expect.arrayContaining([{ emoji: "💀", count: 1 }, { emoji: SKULL_ID, count: 1 }]));
  expect((await allTime(t, skull._id, "sam"))?.count).toBe(1);
});

test("taking reactions back uncounts them, and leaves the message's own count", async () => {
  const t = newBackend();
  const guildId = await addGuild(t);
  const skull = await createSkull(t, guildId, { countReactions: true });
  await sawMessage(t, guildId, ["💀"]);
  await react(t, guildId, "💀", "maya");
  await react(t, guildId, SKULL_ID, "maya");
  await unreact(t, guildId, "💀", "maya");
  expect((await allTime(t, skull._id, "maya"))?.count).toBe(1);
  await unreact(t, guildId, SKULL_ID, "maya");
  expect(await allTime(t, skull._id, "maya")).toBeNull();
  // Sam taking back a reaction that never counted doesn't touch their message's point.
  await unreact(t, guildId, "💀", "sam");
  expect((await allTime(t, skull._id, "sam"))?.count).toBe(1);
});

test("editing a message doesn't touch points from reactions to it", async () => {
  const t = newBackend();
  const guildId = await addGuild(t);
  const skull = await createSkull(t, guildId, { countReactions: true });
  await sawMessage(t, guildId, ["💀"]);
  await react(t, guildId, "💀", "maya");
  await sawMessage(t, guildId, [], { by: null });
  expect(await allTime(t, skull._id, "sam")).toBeNull();
  expect((await allTime(t, skull._id, "maya"))?.count).toBe(1);
});

test("a counted message is announced, when the tracker announces", async () => {
  // Keep the announcement scheduled rather than posting it.
  vi.useFakeTimers();
  const t = newBackend();
  const guildId = await addGuild(t);
  const skull = await createSkull(t, guildId);
  await t.mutation(api.trackers.update, {
    guildId,
    bot: admin,
    trackerId: skull._id,
    announce: { channelId: "123456789012345679", template: "{emoji} That's {target}'s {count} {name}!", ping: false },
  });
  await sawMessage(t, guildId, ["💀"]);
  const scheduled = await t.run((ctx) => ctx.db.system.query("_scheduled_functions").collect());
  expect(scheduled.filter((s) => s.name.includes("announcements"))).toHaveLength(1);
  expect(scheduled.find((s) => s.name.includes("announcements"))?.args[0]).toMatchObject({
    targetId: "sam",
    reactorId: "sam",
  });
});

test("reaction access rules don't apply to emoji use trackers", async () => {
  const t = newBackend();
  const guildId = await addGuild(t);
  const skull = await createSkull(t, guildId);
  const updated = await t.mutation(api.trackers.update, {
    guildId,
    bot: admin,
    trackerId: skull._id,
    access: "roles",
    countReactions: true,
  });
  expect(updated).toMatchObject({ access: "everyone", countReactions: true });
});

test("counting past messages adds what live counting missed, and nothing twice", async () => {
  const t = newBackend();
  const guildId = await addGuild(t);
  const skull = await createSkull(t, guildId);
  await sawMessage(t, guildId, ["💀"]);
  const backfillId = await t.run((ctx) =>
    ctx.db.insert("backfills", {
      guildId,
      trackerId: skull._id,
      status: "running",
      channelIndex: 0,
      scanned: 0,
      counted: 0,
      skipped: [],
      startedAt: 0,
      updatedAt: 0,
    }),
  );
  const at = Date.UTC(2026, 11, 1);
  const added = await t.mutation(internal.backfill.record, {
    backfillId,
    events: [
      { messageId: "m1", channelId: "c1", reactorId: "sam", targetId: "sam", at, emojis: ["💀"] },
      { messageId: "m0", channelId: "c1", reactorId: "sam", targetId: "sam", at, emojis: [SKULL_ID] },
    ],
    profiles: [],
    timezone: "America/Chicago",
    weekStart: "monday",
  });
  expect(added).toBe(1);
  const row = await allTime(t, skull._id, "sam");
  expect(row?.count).toBe(2);
  expect(row?.emojis).toEqual(expect.arrayContaining([{ emoji: "💀", count: 1 }, { emoji: SKULL_ID, count: 1 }]));
});
