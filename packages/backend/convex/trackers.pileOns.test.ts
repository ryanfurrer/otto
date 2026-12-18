/**
 * Pile-ons: with a tracker's `pileOns` on, the first counted reaction on a
 * message counts for its author, and anyone who adds the emoji after that is
 * counted themselves. Off by default.
 */
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { api } from "./_generated/api";
import type { Id } from "./_generated/dataModel";
import { addGuild, newBackend, signIn } from "./test.setup";

const SECRET = "test-bot-secret";
beforeEach(() => vi.stubEnv("BOT_SECRET", SECRET));
afterEach(() => vi.unstubAllEnvs());

type Backend = ReturnType<typeof newBackend>;

/** 🚩 Flags, counting 🚩 and ⛳. */
async function addFlags(t: Backend, guildId: string, fields: { pileOns?: boolean; allowSelf?: boolean } = {}) {
  return await t.run((ctx) =>
    ctx.db.insert("trackers", {
      guildId,
      key: "flags",
      name: "Flags",
      kind: "reaction",
      emoji: "🚩",
      emojiDisplay: "🚩",
      extraEmojis: [{ emoji: "⛳", emojiDisplay: "⛳" }],
      access: "everyone",
      roleIds: [],
      allowSelf: fields.allowSelf ?? false,
      ...(fields.pileOns === undefined ? {} : { pileOns: fields.pileOns }),
      enabled: true,
      createdAt: 0,
    }),
  );
}

const react = (
  t: Backend,
  guildId: string,
  reactorId: string,
  { emoji = "🚩", messageId = "m1", roleIds = [] as string[] } = {},
) =>
  t.mutation(api.trackers.recordReaction, {
    secret: SECRET,
    guildId,
    emoji,
    messageId,
    channelId: "c1",
    reactor: { userId: reactorId, isAdmin: false, roleIds },
    targetId: "author",
    profiles: [],
  });

const unreact = (t: Backend, guildId: string, reactorId: string, { emoji = "🚩", messageId = "m1" } = {}) =>
  t.mutation(api.trackers.removeReaction, { secret: SECRET, guildId, emoji, messageId, reactorId });

/** Everyone's all-time counts, by user. */
async function board(t: Backend, trackerId: Id<"trackers">) {
  const rows = await t.run((ctx) =>
    ctx.db
      .query("trackerTotals")
      .withIndex("by_board", (q) => q.eq("trackerId", trackerId).eq("period", "all").eq("bucket", "all"))
      .collect(),
  );
  return Object.fromEntries(rows.map((r) => [r.userId, r.count]));
}

test("off by default: everyone's reaction counts for the author", async () => {
  const t = newBackend();
  const guildId = await addGuild(t);
  const flags = await addFlags(t, guildId);
  await react(t, guildId, "first");
  await react(t, guildId, "second");
  expect(await board(t, flags)).toEqual({ author: 2 });
});

test("the first reaction counts for the author, later ones for whoever added them", async () => {
  const t = newBackend();
  const guildId = await addGuild(t);
  const flags = await addFlags(t, guildId, { pileOns: true });
  await react(t, guildId, "first");
  await react(t, guildId, "second");
  await react(t, guildId, "third", { emoji: "⛳" });
  expect(await board(t, flags)).toEqual({ author: 1, second: 1, third: 1 });

  const events = await t.run((ctx) => ctx.db.query("trackerEvents").collect());
  const second = events.find((e) => e.reactorId === "second");
  expect(second).toMatchObject({ reactorId: "second", targetId: "second" });
});

test("each message has its own first reaction", async () => {
  const t = newBackend();
  const guildId = await addGuild(t);
  const flags = await addFlags(t, guildId, { pileOns: true });
  await react(t, guildId, "first", { messageId: "m1" });
  await react(t, guildId, "second", { messageId: "m2" });
  expect(await board(t, flags)).toEqual({ author: 2 });
});

test("a second emoji from the first reactor isn't a pile-on", async () => {
  const t = newBackend();
  const guildId = await addGuild(t);
  const flags = await addFlags(t, guildId, { pileOns: true });
  await react(t, guildId, "first");
  await react(t, guildId, "first", { emoji: "⛳" });
  expect(await board(t, flags)).toEqual({ author: 1 });
});

test("removing a pile-on takes the count back from the piler", async () => {
  const t = newBackend();
  const guildId = await addGuild(t);
  const flags = await addFlags(t, guildId, { pileOns: true });
  await react(t, guildId, "first");
  await react(t, guildId, "second");
  await unreact(t, guildId, "second");
  expect(await board(t, flags)).toEqual({ author: 1 });
});

test("removing the first reaction leaves pile-ons where they are", async () => {
  const t = newBackend();
  const guildId = await addGuild(t);
  const flags = await addFlags(t, guildId, { pileOns: true });
  await react(t, guildId, "first");
  await react(t, guildId, "second");
  await unreact(t, guildId, "first");
  expect(await board(t, flags)).toEqual({ second: 1 });
  // The message still has the emoji, so the next one is a pile-on too.
  await react(t, guildId, "third");
  expect(await board(t, flags)).toEqual({ second: 1, third: 1 });
});

test("a reaction that didn't count doesn't make the next one a pile-on", async () => {
  const t = newBackend();
  const guildId = await addGuild(t);
  const flags = await addFlags(t, guildId, { pileOns: true });
  // The author's own reaction is ignored while self-reactions are off.
  await react(t, guildId, "author");
  await react(t, guildId, "first");
  expect(await board(t, flags)).toEqual({ author: 1 });
  expect((await t.run((ctx) => ctx.db.query("trackerEvents").collect())).map((e) => e.reactorId)).toEqual([
    "first",
  ]);
});

test("with self-reactions on, the author piling on their own message counts once more for them", async () => {
  const t = newBackend();
  const guildId = await addGuild(t);
  const flags = await addFlags(t, guildId, { pileOns: true, allowSelf: true });
  await react(t, guildId, "first");
  await react(t, guildId, "author");
  expect(await board(t, flags)).toEqual({ author: 2 });
});

test("someone who can't use the tracker isn't counted as a pile-on", async () => {
  const t = newBackend();
  const guildId = await addGuild(t);
  const flags = await addFlags(t, guildId, { pileOns: true });
  await t.run((ctx) => ctx.db.patch(flags, { access: "roles", roleIds: ["role-flaggers"] }));
  await react(t, guildId, "first", { roleIds: ["role-flaggers"] });
  await react(t, guildId, "outsider");
  expect(await board(t, flags)).toEqual({ author: 1 });
});

test("managers turn it on from the dashboard, and it's audited", async () => {
  const t = newBackend();
  const guildId = await addGuild(t);
  const flags = await addFlags(t, guildId);
  const { as, discordId } = await signIn(t);
  await t.run((ctx) =>
    ctx.db.insert("permissionCache", {
      guildId,
      discordId,
      isMember: true,
      canManage: true,
      isAdmin: false,
      checkedAt: Date.now(),
    }),
  );
  const before = await as.query(api.trackers.list, { guildId });
  expect(before[0].pileOns).toBe(false);

  const after = await as.mutation(api.trackers.update, { guildId, trackerId: flags, pileOns: true });
  expect(after.pileOns).toBe(true);
  const log = await t.run((ctx) => ctx.db.query("auditLog").collect());
  expect(log.at(-1)?.details).toContain("pile-ons → count against the reactor");
});
