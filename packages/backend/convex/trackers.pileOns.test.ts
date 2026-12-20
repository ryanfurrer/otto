/**
 * Pile-ons: with a tracker's `pileOns` on, the first counted reaction on a
 * message counts for its author, and anyone who adds the emoji after that is
 * counted themselves. Off by default.
 */
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { api } from "./_generated/api";
import type { Id } from "./_generated/dataModel";
import {
  announceTemplate,
  DEFAULT_ANNOUNCE_TEMPLATE,
  DEFAULT_PILE_ON_RESCIND_TEMPLATE,
  DEFAULT_PILE_ON_TEMPLATE,
  DEFAULT_RESCIND_TEMPLATE,
} from "./lib/announce";
import { addGuild, newBackend, signIn } from "./test.setup";

const SECRET = "test-bot-secret";
beforeEach(() => vi.stubEnv("BOT_SECRET", SECRET));
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

type Backend = ReturnType<typeof newBackend>;

const ANNOUNCE_CHANNEL = "announce-channel";

/** 🚩 Flags, counting 🚩 and ⛳. */
async function addFlags(
  t: Backend,
  guildId: string,
  fields: {
    pileOns?: boolean;
    allowSelf?: boolean;
    announce?: { template: string; pileOnTemplate?: string; pileOnRescindTemplate?: string };
  } = {},
) {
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
      ...(fields.announce ? { announce: { channelId: ANNOUNCE_CHANNEL, ping: false, ...fields.announce } } : {}),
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

test("each kind of announcement picks its own template, with defaults for ones never set", () => {
  const announce = {
    template: "counted",
    rescindTemplate: "taken back",
    pileOnTemplate: "piled on",
    pileOnRescindTemplate: "pile-on taken back",
  };
  expect(announceTemplate(announce)).toBe("counted");
  expect(announceTemplate(announce, "count")).toBe("counted");
  expect(announceTemplate(announce, "pileOn")).toBe("piled on");
  expect(announceTemplate(announce, "rescind")).toBe("taken back");
  expect(announceTemplate(announce, "pileOnRescind")).toBe("pile-on taken back");

  const bare = { template: DEFAULT_ANNOUNCE_TEMPLATE };
  expect(announceTemplate(bare, "pileOn")).toBe(DEFAULT_PILE_ON_TEMPLATE);
  expect(announceTemplate(bare, "rescind")).toBe(DEFAULT_RESCIND_TEMPLATE);
  expect(announceTemplate(bare, "pileOnRescind")).toBe(DEFAULT_PILE_ON_RESCIND_TEMPLATE);
});

/** Fake Discord. Returns the messages posted in the announcement channel. */
function fakeDiscord(guildId: string) {
  vi.stubEnv("DISCORD_BOT_TOKEN", "test-token");
  const posted: string[] = [];
  vi.stubGlobal("fetch", async (input: RequestInfo | URL, init: RequestInit = {}) => {
    const path = String(input instanceof Request ? input.url : input).replace("https://discord.com/api/v10", "");
    const json = (data: unknown) =>
      new Response(JSON.stringify(data), { status: 200, headers: { "Content-Type": "application/json" } });
    if (path === `/channels/${ANNOUNCE_CHANNEL}`) return json({ guild_id: guildId });
    if (path === `/channels/${ANNOUNCE_CHANNEL}/messages` && init.method === "POST") {
      posted.push(JSON.parse(String(init.body)).content);
      return json({ id: `posted-${posted.length}` });
    }
    return new Response("not faked", { status: 500 });
  });
  return posted;
}

test("a pile-on posts the pile-on message, and the first reaction the normal one", async () => {
  vi.useFakeTimers();
  const t = newBackend();
  const guildId = await addGuild(t);
  const posted = fakeDiscord(guildId);
  await addFlags(t, guildId, { pileOns: true, announce: { template: DEFAULT_ANNOUNCE_TEMPLATE } });
  await react(t, guildId, "first");
  await react(t, guildId, "second");
  await t.finishAllScheduledFunctions(vi.runAllTimers);
  expect(posted).toEqual([
    "🚩 <@author> has received their 1st Flags from <@first>!",
    "🚩 <@second> piled on and got a Flags (1st)",
  ]);
});

test("a pile-on uses the tracker's own pile-on message when it has one", async () => {
  vi.useFakeTimers();
  const t = newBackend();
  const guildId = await addGuild(t);
  const posted = fakeDiscord(guildId);
  await addFlags(t, guildId, {
    pileOns: true,
    announce: { template: DEFAULT_ANNOUNCE_TEMPLATE, pileOnTemplate: "{reactor} joined in on {link} ({count})" },
  });
  await react(t, guildId, "first");
  await react(t, guildId, "second");
  await react(t, guildId, "second", { messageId: "m2" });
  await react(t, guildId, "third", { messageId: "m2" });
  await t.finishAllScheduledFunctions(vi.runAllTimers);
  expect(posted.filter((p) => p.includes("joined in"))).toEqual([
    `<@second> joined in on https://discord.com/channels/${guildId}/c1/m1 (1st)`,
    `<@third> joined in on https://discord.com/channels/${guildId}/c1/m2 (1st)`,
  ]);
});

test("with pile-ons off, every reaction posts the normal message", async () => {
  vi.useFakeTimers();
  const t = newBackend();
  const guildId = await addGuild(t);
  const posted = fakeDiscord(guildId);
  await addFlags(t, guildId, { announce: { template: DEFAULT_ANNOUNCE_TEMPLATE, pileOnTemplate: "piled on" } });
  // The count is read when the announcement posts, so post each before the next reaction.
  await react(t, guildId, "first");
  await t.finishAllScheduledFunctions(vi.runAllTimers);
  await react(t, guildId, "second");
  await t.finishAllScheduledFunctions(vi.runAllTimers);
  expect(posted).toEqual([
    "🚩 <@author> has received their 1st Flags from <@first>!",
    "🚩 <@author> has received their 2nd Flags from <@second>!",
  ]);
});

test("taking back a pile-on posts the pile-on take-back message", async () => {
  vi.useFakeTimers();
  const t = newBackend();
  const guildId = await addGuild(t);
  const posted = fakeDiscord(guildId);
  await addFlags(t, guildId, { pileOns: true, announce: { template: DEFAULT_ANNOUNCE_TEMPLATE } });
  await react(t, guildId, "first");
  await react(t, guildId, "second");
  await t.finishAllScheduledFunctions(vi.runAllTimers);
  posted.length = 0;
  await unreact(t, guildId, "second");
  await t.finishAllScheduledFunctions(vi.runAllTimers);
  expect(posted).toEqual(["🚩 <@second> took back a pile-on and lost one Flags."]);
});

test("taking back a pile-on uses the tracker's own message when it has one", async () => {
  vi.useFakeTimers();
  const t = newBackend();
  const guildId = await addGuild(t);
  const posted = fakeDiscord(guildId);
  await addFlags(t, guildId, {
    pileOns: true,
    announce: { template: DEFAULT_ANNOUNCE_TEMPLATE, pileOnRescindTemplate: "{reactor} backed off {link} ({count})" },
  });
  // "third" piles on two messages, then takes one back: {count} is what they have left.
  for (const messageId of ["m1", "m2"]) {
    await react(t, guildId, "first", { messageId });
    await react(t, guildId, "third", { messageId });
  }
  await t.finishAllScheduledFunctions(vi.runAllTimers);
  posted.length = 0;
  await unreact(t, guildId, "third", { messageId: "m2" });
  await t.finishAllScheduledFunctions(vi.runAllTimers);
  expect(posted).toEqual([`<@third> backed off https://discord.com/channels/${guildId}/c1/m2 (1st)`]);
});

test("taking back the first reaction still posts the normal take-back message", async () => {
  vi.useFakeTimers();
  const t = newBackend();
  const guildId = await addGuild(t);
  const posted = fakeDiscord(guildId);
  await addFlags(t, guildId, {
    pileOns: true,
    announce: { template: DEFAULT_ANNOUNCE_TEMPLATE, pileOnRescindTemplate: "pile-on taken back" },
  });
  await react(t, guildId, "first");
  await react(t, guildId, "second");
  await t.finishAllScheduledFunctions(vi.runAllTimers);
  posted.length = 0;
  await unreact(t, guildId, "first");
  await t.finishAllScheduledFunctions(vi.runAllTimers);
  expect(posted).toEqual(["<@first> has rescinded one 🚩 Flags from <@author>."]);
});

test("the author taking back their own first reaction isn't a pile-on take-back", async () => {
  vi.useFakeTimers();
  const t = newBackend();
  const guildId = await addGuild(t);
  const posted = fakeDiscord(guildId);
  await addFlags(t, guildId, {
    pileOns: true,
    allowSelf: true,
    announce: { template: DEFAULT_ANNOUNCE_TEMPLATE, pileOnRescindTemplate: "pile-on taken back" },
  });
  await react(t, guildId, "author");
  await t.finishAllScheduledFunctions(vi.runAllTimers);
  posted.length = 0;
  await unreact(t, guildId, "author");
  await t.finishAllScheduledFunctions(vi.runAllTimers);
  expect(posted).toEqual(["<@author> has rescinded one 🚩 Flags from <@author>."]);
});

test("managers set the pile-on message from the dashboard, and an empty one is refused", async () => {
  const t = newBackend();
  const guildId = await addGuild(t);
  const flags = await addFlags(t, guildId, { pileOns: true });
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
  const announce = {
    channelId: "123456789012345678",
    template: DEFAULT_ANNOUNCE_TEMPLATE,
    ping: false,
    pileOnTemplate: "  {target} piled on  ",
  };
  const saved = await as.mutation(api.trackers.update, { guildId, trackerId: flags, announce });
  expect(saved.announce?.pileOnTemplate).toBe("{target} piled on");

  await expect(
    as.mutation(api.trackers.update, { guildId, trackerId: flags, announce: { ...announce, pileOnTemplate: " " } }),
  ).rejects.toThrow("The pile-on message can't be empty.");

  const withTakeBack = await as.mutation(api.trackers.update, {
    guildId,
    trackerId: flags,
    announce: { ...announce, pileOnRescindTemplate: " {target} backed off " },
  });
  expect(withTakeBack.announce?.pileOnRescindTemplate).toBe("{target} backed off");
  await expect(
    as.mutation(api.trackers.update, {
      guildId,
      trackerId: flags,
      announce: { ...announce, pileOnRescindTemplate: "" },
    }),
  ).rejects.toThrow("The pile-on take-back message can't be empty.");
});
