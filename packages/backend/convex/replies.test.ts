/**
 * Member replies: saved replies only chosen members set off by @mentioning
 * Otto. They fire for their members only, respect their phrases, cooldown and
 * chance, and never answer anyone else's question or feed the AI.
 */
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { api, internal } from "./_generated/api";
import type { Id } from "./_generated/dataModel";
import { chanceLabel, cooldownLabel, matchReply, memberReplyCandidates, REPLY_LIMITS } from "./lib/replies";
import { addGuild, newBackend } from "./test.setup";

const SECRET = "test-bot-secret";
beforeEach(() => {
  vi.stubEnv("BOT_SECRET", SECRET);
  // Every chance roll hits unless a test says otherwise.
  vi.spyOn(Math, "random").mockReturnValue(0);
});
afterEach(() => {
  vi.unstubAllEnvs();
  vi.useRealTimers();
  vi.restoreAllMocks();
});

type Backend = ReturnType<typeof newBackend>;

const MEMBER = "111111111111111111";
const OTHER = "222222222222222222";
const manager = { secret: SECRET, userId: "999999999999999999", isAdmin: true, roleIds: [] };

async function setup() {
  const t = newBackend();
  const guildId = await addGuild(t);
  return { t, guildId };
}

function save(
  t: Backend,
  guildId: string,
  fields: Partial<{
    replyId: Id<"savedReplies">;
    name: string;
    triggers: string[];
    reply: string;
    alternatives: string[];
    enabled: boolean;
    members: { userId: string; name: string }[];
    chance: number;
    cooldownMinutes: number;
  }> = {},
) {
  return t.mutation(api.replies.save, {
    guildId,
    bot: manager,
    name: "The essay",
    triggers: [],
    reply: "An essay, just for you.",
    members: [{ userId: MEMBER, name: "Member" }],
    ...fields,
  });
}

const fire = (t: Backend, guildId: string, userId: string, text = "hey") =>
  t.mutation(api.replies.fireMemberReply, { secret: SECRET, guildId, userId, text });

test("a member reply fires only for its members", async () => {
  const { t, guildId } = await setup();
  await save(t, guildId);
  expect(await fire(t, guildId, MEMBER)).toEqual({ text: "An essay, just for you.", name: "The essay" });
  expect(await fire(t, guildId, OTHER)).toBeNull();
});

test("new member replies fire 1 in 3 times and wait 10 minutes by default", async () => {
  vi.useFakeTimers();
  vi.setSystemTime(new Date("2026-12-17T12:00:00Z"));
  const { t, guildId } = await setup();
  const replyId = await save(t, guildId);
  const saved = await t.run((ctx) => ctx.db.get(replyId));
  expect(saved).toMatchObject({ chance: 3, cooldownMinutes: 10, forMembers: true });

  expect(await fire(t, guildId, MEMBER)).not.toBeNull();
  vi.setSystemTime(new Date("2026-12-17T12:09:00Z"));
  expect(await fire(t, guildId, MEMBER)).toBeNull();
  vi.setSystemTime(new Date("2026-12-17T12:10:01Z"));
  expect(await fire(t, guildId, MEMBER)).not.toBeNull();
});

test("no wait means every mention fires", async () => {
  const { t, guildId } = await setup();
  await save(t, guildId, { cooldownMinutes: 0 });
  expect(await fire(t, guildId, MEMBER)).not.toBeNull();
  expect(await fire(t, guildId, MEMBER)).not.toBeNull();
});

test("chance: a missed roll lets the message through and starts no cooldown", async () => {
  const { t, guildId } = await setup();
  await save(t, guildId, { chance: 3 });
  const random = vi.mocked(Math.random).mockReturnValue(0.5);
  expect(await fire(t, guildId, MEMBER)).toBeNull();
  random.mockReturnValue(0.2);
  expect(await fire(t, guildId, MEMBER)).not.toBeNull();
});

test("with phrases, the member has to say one", async () => {
  const { t, guildId } = await setup();
  await save(t, guildId, { triggers: ["essay please"], cooldownMinutes: 0 });
  expect(await fire(t, guildId, MEMBER, "what's up")).toBeNull();
  expect(await fire(t, guildId, MEMBER, "Essay, please!")).not.toBeNull();
});

test("a phrase match beats a reply with no phrases, and a cooling one falls through to the next", async () => {
  const { t, guildId } = await setup();
  await save(t, guildId, { name: "Anything", reply: "general", cooldownMinutes: 0 });
  await save(t, guildId, { name: "Specific", reply: "specific", triggers: ["poem"], cooldownMinutes: 60 });
  expect((await fire(t, guildId, MEMBER, "a poem please"))?.name).toBe("Specific");
  // Specific is resting now, so the catch-all answers.
  expect((await fire(t, guildId, MEMBER, "a poem please"))?.name).toBe("Anything");
});

test("turned-off replies and inactive servers don't fire", async () => {
  const { t, guildId } = await setup();
  const replyId = await save(t, guildId, { enabled: false });
  expect(await fire(t, guildId, MEMBER)).toBeNull();
  await t.mutation(api.replies.setEnabled, { guildId, bot: manager, replyId, enabled: true });
  await t.run(async (ctx) => {
    const g = await ctx.db
      .query("guilds")
      .withIndex("by_guildId", (q) => q.eq("guildId", guildId))
      .unique();
    await ctx.db.patch(g!._id, { active: false });
  });
  expect(await fire(t, guildId, MEMBER)).toBeNull();
});

test("saving: phrases are optional only with members, and limits are checked", async () => {
  const { t, guildId } = await setup();
  await expect(save(t, guildId, { members: [] })).rejects.toThrow(/at least one phrase/);
  await expect(save(t, guildId, { members: [{ userId: "nope", name: "x" }] })).rejects.toThrow(/doesn't look right/);
  await expect(save(t, guildId, { chance: 0 })).rejects.toThrow(/chance/);
  await expect(save(t, guildId, { cooldownMinutes: 1.5 })).rejects.toThrow(/wait/);
  const many = Array.from({ length: 11 }, (_, i) => ({ userId: `1000000000000000${10 + i}`, name: `M${i}` }));
  await expect(save(t, guildId, { members: many })).rejects.toThrow(/10 chosen members/);
  // Duplicates collapse.
  const id = await save(t, guildId, { members: [{ userId: MEMBER, name: "A" }, { userId: MEMBER, name: "B" }] });
  expect((await t.run((ctx) => ctx.db.get(id)))?.members).toEqual([{ userId: MEMBER, name: "A" }]);
});

test("switching a reply back to everyone clears its member settings", async () => {
  const { t, guildId } = await setup();
  const replyId = await save(t, guildId, { triggers: ["essay"], chance: 5 });
  await save(t, guildId, { replyId, triggers: ["essay"], members: [] });
  const row = await t.run((ctx) => ctx.db.get(replyId));
  expect(row?.members).toBeUndefined();
  expect(row?.forMembers).toBeUndefined();
  expect(row?.chance).toBeUndefined();
  expect(row?.cooldownMinutes).toBeUndefined();
  expect(await fire(t, guildId, MEMBER, "essay")).toBeNull();
});

test("the bot's live list has turned-on member replies of active servers", async () => {
  const { t, guildId } = await setup();
  await save(t, guildId, { name: "On" });
  await save(t, guildId, { name: "Off", enabled: false });
  await save(t, guildId, { name: "Everyone", triggers: ["hello"], members: [] });
  const live = await t.query(api.replies.memberRepliesForBot, { secret: SECRET });
  expect(live).toHaveLength(1);
  expect(live[0].guildId).toBe(guildId);
  expect(live[0].replies).toHaveLength(1);
  expect(live[0].replies[0].members.map((m) => m.userId)).toEqual([MEMBER]);
});

test("member replies stay out of normal answering and the AI's facts", async () => {
  const { t, guildId } = await setup();
  await save(t, guildId, { triggers: ["essay"] });
  await save(t, guildId, { name: "Rules", triggers: ["rules"], reply: "Be kind.", members: [] });
  const server = await t.query(internal.replies.forAnswer, { guildId });
  expect(server?.replies.map((r) => r.name)).toEqual(["Rules"]);
});

test("deleting a reply deletes when it last fired", async () => {
  const { t, guildId } = await setup();
  const replyId = await save(t, guildId);
  await fire(t, guildId, MEMBER);
  expect(await t.run((ctx) => ctx.db.query("replyFires").collect())).toHaveLength(1);
  await t.mutation(api.replies.remove, { guildId, bot: manager, replyId });
  expect(await t.run((ctx) => ctx.db.query("replyFires").collect())).toHaveLength(0);
});

test("matching helpers", () => {
  const replies = [
    { name: "member", triggers: ["essay"], enabled: true, members: [{ userId: MEMBER, name: "M" }] },
    { name: "everyone", triggers: ["rules"], enabled: true },
  ];
  // Phrase matching for everyone skips member replies.
  expect(matchReply("essay", replies)).toBeNull();
  expect(matchReply("the rules?", replies)?.reply.name).toBe("everyone");
  expect(memberReplyCandidates("an essay", MEMBER, replies).map((r) => r.name)).toEqual(["member"]);
  expect(memberReplyCandidates("an essay", OTHER, replies)).toEqual([]);
  expect(chanceLabel(undefined)).toBe("Every time");
  expect(chanceLabel(2)).toBe("Half the time");
  expect(chanceLabel(5)).toBe("1 in 5 times");
  expect(cooldownLabel(0)).toBe("No wait");
  expect(cooldownLabel(10)).toBe("10 minutes");
  expect(cooldownLabel(60)).toBe("1 hour");
  expect(cooldownLabel(1440)).toBe("1 day");
});

const savedNames = (t: Backend, replyId: Id<"savedReplies">) =>
  t.run(async (ctx) => (await ctx.db.get(replyId))?.members?.map((m) => m.name));

test("renaming a member updates their saved name on the server's member replies, and nothing else", async () => {
  const { t, guildId } = await setup();
  const both = await save(t, guildId, {
    members: [
      { userId: MEMBER, name: "Old name" },
      { userId: OTHER, name: "Other" },
    ],
  });
  const off = await save(t, guildId, { name: "Off", enabled: false, members: [{ userId: MEMBER, name: "Old name" }] });
  const notThem = await save(t, guildId, { name: "Not them", members: [{ userId: OTHER, name: "Other" }] });
  const elsewhere = await addGuild(t, "999000999000999000");
  const otherServer = await save(t, elsewhere, { members: [{ userId: MEMBER, name: "Old name" }] });

  const rename = (name: string) =>
    t.mutation(api.replies.renameMember, { secret: SECRET, guildId, userId: MEMBER, name });
  expect(await rename("  New   name ")).toBe(2);
  expect(await savedNames(t, both)).toEqual(["New name", "Other"]);
  expect(await savedNames(t, off)).toEqual(["New name"]);
  expect(await savedNames(t, notThem)).toEqual(["Other"]);
  expect(await savedNames(t, otherServer)).toEqual(["Old name"]);

  // The same name again, or a blank one, writes nothing.
  expect(await rename("New name")).toBe(0);
  expect(await rename("   ")).toBe(0);
});

test("a member reply firing brings the member's saved name up to date", async () => {
  const { t, guildId } = await setup();
  const replyId = await save(t, guildId, { cooldownMinutes: 0, members: [{ userId: MEMBER, name: "Old name" }] });
  await t.mutation(api.replies.fireMemberReply, { secret: SECRET, guildId, userId: MEMBER, text: "hey", name: "New name" });
  expect(await savedNames(t, replyId)).toEqual(["New name"]);

  // A missed roll doesn't fire, so it doesn't rename either.
  vi.mocked(Math.random).mockReturnValue(0.99);
  await t.mutation(api.replies.save, {
    guildId,
    bot: manager,
    replyId,
    name: "The essay",
    triggers: [],
    reply: "An essay, just for you.",
    members: [{ userId: MEMBER, name: "New name" }],
    chance: 3,
    cooldownMinutes: 0,
  });
  expect(
    await t.mutation(api.replies.fireMemberReply, { secret: SECRET, guildId, userId: MEMBER, text: "hey", name: "Newer" }),
  ).toBeNull();
  expect(await savedNames(t, replyId)).toEqual(["New name"]);
});

test("a reply keeps up to the phrase limit, trimmed and deduped, and the last one still matches", async () => {
  const { t, guildId } = await setup();
  const triggers = [
    "  Artist   role ",
    "artist role!",
    ...Array.from({ length: REPLY_LIMITS.triggers + 10 }, (_, i) => `phrase number ${i} here`),
  ];
  const id = await save(t, guildId, { triggers, members: [] });
  const saved = await t.run((ctx) => ctx.db.get(id));
  expect(saved?.triggers).toHaveLength(REPLY_LIMITS.triggers);
  expect(saved?.triggers[0]).toBe("Artist role");
  expect(saved?.triggers.at(-1)).toBe(`phrase number ${REPLY_LIMITS.triggers - 2} here`);
  const { replies } = await t.query(api.replies.list, { guildId, bot: manager });
  expect(matchReply(`phrase number ${REPLY_LIMITS.triggers - 2} here`, replies)?.reply.name).toBe("The essay");
});

test("emoji in a reply are stored as written and count by UTF-16 code units", async () => {
  const { t, guildId } = await setup();
  const custom = "<:kudos:123456789012345678>";
  const text = `Thanks ${custom} 🙂 🧑‍💻`;
  const id = await save(t, guildId, { triggers: ["thanks"], members: [], reply: text });
  expect((await t.run((ctx) => ctx.db.get(id)))?.reply).toBe(text);

  // Exactly at the limit saves, one over doesn't. 🙂 is two code units.
  const atLimit = "a".repeat(REPLY_LIMITS.reply - 2) + "🙂";
  await save(t, guildId, { triggers: ["limit"], members: [], reply: atLimit });
  const over = "a".repeat(REPLY_LIMITS.reply - 1) + "🙂";
  await expect(save(t, guildId, { triggers: ["over"], members: [], reply: over })).rejects.toThrow(/2000 characters/);
});

// ------------------------------------------------------------ variations

/** A fixed pseudo-random sequence, so runs repeat. */
function seeded(seed: number) {
  let x = seed;
  return () => {
    x = (x * 1664525 + 1013904223) % 4294967296;
    return x / 4294967296;
  };
}

const ask = (t: Backend, guildId: string, question: string) =>
  t.action(api.replies.answer, {
    secret: SECRET,
    guildId,
    channelName: "general",
    userId: OTHER,
    askerName: "Sam",
    question,
    recent: [],
  });

const fires = (t: Backend) => t.run((ctx) => ctx.db.query("replyFires").collect());

test("alternatives are saved trimmed and deduped, and the list sends them to the dashboard", async () => {
  const { t, guildId } = await setup();
  const id = await save(t, guildId, {
    members: [],
    triggers: ["hello"],
    reply: "Hello!",
    alternatives: [" Hi there ", "", "Hello!", "Hi there", "Hey"],
  });
  expect((await t.run((ctx) => ctx.db.get(id)))?.alternatives).toEqual(["Hi there", "Hey"]);
  const { replies } = await t.query(api.replies.list, { guildId, bot: manager });
  expect(replies[0].alternatives).toEqual(["Hi there", "Hey"]);

  // Editing them away leaves a plain reply with nothing stored.
  await save(t, guildId, { replyId: id, members: [], triggers: ["hello"], reply: "Hello!" });
  expect((await t.run((ctx) => ctx.db.get(id)))?.alternatives).toBeUndefined();
});

test("a reply can have 10 variations, the first included, and each is capped at 2,000 characters", async () => {
  const { t, guildId } = await setup();
  const nine = Array.from({ length: 9 }, (_, i) => `variation ${i}`);
  await save(t, guildId, { members: [], triggers: ["ten"], alternatives: nine });
  await expect(save(t, guildId, { members: [], triggers: ["eleven"], alternatives: [...nine, "too many"] })).rejects.toThrow(
    /10 variations at most/,
  );
  const atLimit = "a".repeat(REPLY_LIMITS.reply - 2) + "🙂";
  await save(t, guildId, { members: [], triggers: ["limit"], alternatives: [atLimit] });
  await expect(
    save(t, guildId, { members: [], triggers: ["over"], alternatives: ["a".repeat(REPLY_LIMITS.reply - 1) + "🙂"] }),
  ).rejects.toThrow(/2000 characters/);
});

test("rows saved before variations existed still work", async () => {
  const { t, guildId } = await setup();
  await t.run((ctx) =>
    ctx.db.insert("savedReplies", {
      guildId,
      name: "Old",
      triggers: ["old question"],
      reply: "Old answer.",
      enabled: true,
      updatedAt: 1,
    }),
  );
  const { replies } = await t.query(api.replies.list, { guildId, bot: manager });
  expect(replies[0]).toMatchObject({ reply: "Old answer.", alternatives: [] });
  expect(await ask(t, guildId, "an old question?")).toEqual({ kind: "saved", text: "Old answer.", name: "Old" });
});

test("a reply with one variation answers as before and keeps nothing about it", async () => {
  const { t, guildId } = await setup();
  await save(t, guildId, { members: [], triggers: ["rules"], reply: "Be kind." });
  for (let i = 0; i < 3; i++) expect(await ask(t, guildId, "the rules?")).toEqual({ kind: "saved", text: "Be kind.", name: "The essay" });
  expect(await fires(t)).toHaveLength(0);
});

test("answers choose among the variations and never send the same one twice in a row", async () => {
  const { t, guildId } = await setup();
  const alternatives = ["Hey!", "Hi there!", "Howdy!"];
  await save(t, guildId, { members: [], triggers: ["hello"], reply: "Hello!", alternatives });
  vi.mocked(Math.random).mockImplementation(seeded(7));

  const sent: string[] = [];
  for (let i = 0; i < 40; i++) {
    const result = await ask(t, guildId, "hello otto");
    expect(result.kind).toBe("saved");
    if (result.kind === "saved") sent.push(result.text);
  }
  for (let i = 1; i < sent.length; i++) expect(sent[i]).not.toBe(sent[i - 1]);
  expect(new Set(sent)).toEqual(new Set(["Hello!", ...alternatives]));
  // One small row remembers the last one, and it isn't the cooldown clock of a reply that has none.
  const rows = await fires(t);
  expect(rows).toHaveLength(1);
  expect(rows[0].at).toBe(0);
});

test("answers count each use whether or not there are variations", async () => {
  const { t, guildId } = await setup();
  await save(t, guildId, { members: [], triggers: ["a"], reply: "A" });
  await save(t, guildId, { name: "B", members: [], triggers: ["b"], reply: "B", alternatives: ["B2"] });
  await ask(t, guildId, "a");
  await ask(t, guildId, "b");
  const uses = (await t.run((ctx) => ctx.db.query("usageDaily").collect())).filter((r) => r.feature === "saved reply");
  expect(uses.reduce((sum, row) => sum + row.count, 0)).toBe(2);
});

test("editing variations down doesn't break the next pick", async () => {
  const { t, guildId } = await setup();
  const id = await save(t, guildId, { members: [], triggers: ["hello"], reply: "1", alternatives: ["2", "3", "4"] });
  vi.mocked(Math.random).mockReturnValue(0.99);
  await ask(t, guildId, "hello"); // last = 3
  await save(t, guildId, { replyId: id, members: [], triggers: ["hello"], reply: "1", alternatives: ["2"] });
  const result = await ask(t, guildId, "hello");
  expect(result).toMatchObject({ kind: "saved" });
  expect(["1", "2"]).toContain(result.kind === "saved" ? result.text : "");
});

test("the AI's facts and the answer's choice come from the same reply", async () => {
  const { t, guildId } = await setup();
  await save(t, guildId, { members: [], triggers: ["rules"], reply: "Be kind.", alternatives: ["Be nice."] });
  const server = await t.query(internal.replies.forAnswer, { guildId });
  expect(server?.replies[0]).toMatchObject({ reply: "Be kind.", extraReplies: 1 });
});

test("member replies choose among the variations too, never the same one twice in a row", async () => {
  const { t, guildId } = await setup();
  const alternatives = ["Two.", "Three."];
  await save(t, guildId, { reply: "One.", alternatives, chance: 1, cooldownMinutes: 0 });
  vi.mocked(Math.random).mockImplementation(seeded(11));
  const sent: string[] = [];
  for (let i = 0; i < 40; i++) sent.push((await fire(t, guildId, MEMBER))!.text);
  for (let i = 1; i < sent.length; i++) expect(sent[i]).not.toBe(sent[i - 1]);
  expect(new Set(sent)).toEqual(new Set(["One.", ...alternatives]));
  expect(await fires(t)).toHaveLength(1);
});

test("member replies with variations still respect their cooldown and chance", async () => {
  vi.useFakeTimers();
  vi.setSystemTime(new Date("2026-12-17T12:00:00Z"));
  const { t, guildId } = await setup();
  await save(t, guildId, { reply: "One.", alternatives: ["Two."], chance: 3, cooldownMinutes: 10 });

  // A missed roll sends nothing and remembers nothing.
  vi.mocked(Math.random).mockReturnValue(0.5);
  expect(await fire(t, guildId, MEMBER)).toBeNull();
  expect(await fires(t)).toHaveLength(0);

  // 0.2 hits the 1 in 3 roll and picks the first (any pick is fine when none went out yet).
  vi.mocked(Math.random).mockReturnValue(0.2);
  const first = await fire(t, guildId, MEMBER);
  expect(first).not.toBeNull();
  const [row] = await fires(t);
  const remembered = row.lastVariant;

  // Resting: no reply, and the remembered variation is untouched.
  vi.setSystemTime(new Date("2026-12-17T12:09:00Z"));
  expect(await fire(t, guildId, MEMBER)).toBeNull();
  expect((await fires(t))[0]).toMatchObject({ lastVariant: remembered, at: row.at });

  // Rested: it fires again, with the other one.
  vi.setSystemTime(new Date("2026-12-17T12:10:01Z"));
  const second = await fire(t, guildId, MEMBER);
  expect(second).not.toBeNull();
  expect(second!.text).not.toBe(first!.text);
});

test("a member reply with one variation stores no choice", async () => {
  const { t, guildId } = await setup();
  await save(t, guildId, { chance: 1, cooldownMinutes: 0 });
  await fire(t, guildId, MEMBER);
  expect((await fires(t))[0].lastVariant).toBeUndefined();
});

test("deleting a reply with variations deletes what it remembered", async () => {
  const { t, guildId } = await setup();
  const replyId = await save(t, guildId, { members: [], triggers: ["hi"], reply: "A", alternatives: ["B"] });
  await ask(t, guildId, "hi");
  expect(await fires(t)).toHaveLength(1);
  await t.mutation(api.replies.remove, { guildId, bot: manager, replyId });
  expect(await fires(t)).toHaveLength(0);
});
