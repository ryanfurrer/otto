/**
 * Soundboard trackers: who plays soundboard sounds most. Every play counts,
 * for whoever played it, when the tracker counts that sound and that channel.
 */
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { api, internal } from "./_generated/api";
import type { Id } from "./_generated/dataModel";
import { toSound } from "./soundboard";
import { addGuild, newBackend } from "./test.setup";

const SECRET = "test-bot-secret";
beforeEach(() => vi.stubEnv("BOT_SECRET", SECRET));
afterEach(() => vi.unstubAllEnvs());

type Backend = ReturnType<typeof newBackend>;

const admin = { secret: SECRET, userId: "42", isAdmin: true, roleIds: [] };
const VOICE = "223456789012345678";
const OTHER_VOICE = "323456789012345678";
const AIRHORN = "1";
const BRUH = "423456789012345678";
const QUACK = "523456789012345678";
/** A sound someone brought from another server. */
const ELSEWHERE = "623456789012345678";

/** Sounds this server and Discord have, as the bot names them. Anything else is from another server. */
const KNOWN: Record<string, { name: string; emoji?: string }> = {
  [AIRHORN]: { name: "airhorn", emoji: "📯" },
  [BRUH]: { name: "bruh", emoji: "😐" },
  [QUACK]: { name: "quack" },
};

const play = (t: Backend, guildId: string, soundId: string, userId = "sam", channelId = VOICE) =>
  t.mutation(api.trackers.recordSound, {
    secret: SECRET,
    guildId,
    channelId,
    channelPath: [channelId, "category-1"],
    soundId,
    ...(KNOWN[soundId] ? { sound: KNOWN[soundId] } : {}),
    player: { userId, username: userId, displayName: userId },
  });

/** A leaderboard entry's sound breakdown. Only soundboard boards have one. */
const soundsOf = (entry: object | undefined) => (entry && "sounds" in entry ? entry.sounds : undefined);

const allTime = (t: Backend, trackerId: Id<"trackers">, userId: string) =>
  t.run((ctx) =>
    ctx.db
      .query("trackerTotals")
      .withIndex("by_board_user", (q) =>
        q.eq("trackerId", trackerId).eq("period", "all").eq("bucket", "all").eq("userId", userId),
      )
      .unique(),
  );

test("a tracker for every sound counts each play for whoever played it", async () => {
  const t = newBackend();
  const guildId = await addGuild(t);
  const board = await t.mutation(api.trackers.create, { guildId, bot: admin, kind: "soundboard", name: "DJ", voiceSeat: "busiest" });
  expect(board).toMatchObject({ kind: "soundboard", emojiDisplay: "🔊", sounds: [] });
  await play(t, guildId, AIRHORN);
  await play(t, guildId, BRUH);
  await play(t, guildId, AIRHORN, "maya");
  expect((await allTime(t, board._id, "sam"))?.count).toBe(2);
  expect((await allTime(t, board._id, "maya"))?.count).toBe(1);
  const profile = await t.run((ctx) =>
    ctx.db
      .query("discordUsers")
      .withIndex("by_userId", (q) => q.eq("userId", "maya"))
      .unique(),
  );
  expect(profile?.displayName).toBe("maya");
});

test("a tracker for chosen sounds only counts those", async () => {
  const t = newBackend();
  const guildId = await addGuild(t);
  const board = await t.mutation(api.trackers.create, {
    guildId,
    bot: admin,
    kind: "soundboard",
    voiceSeat: "busiest",
    name: "Bruh",
    sounds: [{ id: BRUH, name: "bruh", emoji: "😐" }],
  });
  expect(board.sounds).toEqual([{ id: BRUH, name: "bruh", emoji: "😐" }]);
  const ignored = await play(t, guildId, AIRHORN);
  expect(ignored.counted).toEqual([]);
  const counted = await play(t, guildId, BRUH);
  expect(counted.counted).toEqual(["Bruh"]);
  expect((await allTime(t, board._id, "sam"))?.count).toBe(1);
});

test("channel filters apply to voice channels and their categories", async () => {
  const t = newBackend();
  const guildId = await addGuild(t);
  const board = await t.mutation(api.trackers.create, {
    guildId,
    bot: admin,
    kind: "soundboard",
    voiceSeat: "busiest",
    name: "DJ",
    channelMode: "only",
    channelIds: [VOICE],
  });
  await play(t, guildId, AIRHORN, "sam", OTHER_VOICE);
  expect(await allTime(t, board._id, "sam")).toBeNull();
  await play(t, guildId, AIRHORN, "sam", VOICE);
  expect((await allTime(t, board._id, "sam"))?.count).toBe(1);
});

test("turned-off trackers don't count", async () => {
  const t = newBackend();
  const guildId = await addGuild(t);
  const board = await t.mutation(api.trackers.create, { guildId, bot: admin, kind: "soundboard", name: "DJ", voiceSeat: "busiest" });
  await t.mutation(api.trackers.update, { guildId, bot: admin, trackerId: board._id, enabled: false });
  await play(t, guildId, AIRHORN);
  expect(await allTime(t, board._id, "sam")).toBeNull();
});

test("changing the sounds, and back to every sound", async () => {
  const t = newBackend();
  const guildId = await addGuild(t);
  const board = await t.mutation(api.trackers.create, { guildId, bot: admin, kind: "soundboard", name: "DJ", voiceSeat: "busiest" });
  const chosen = await t.mutation(api.trackers.update, {
    guildId,
    bot: admin,
    trackerId: board._id,
    sounds: [{ id: AIRHORN, name: " airhorn " }, { id: AIRHORN, name: "airhorn" }],
  });
  expect(chosen.sounds).toEqual([{ id: AIRHORN, name: "airhorn" }]);
  const every = await t.mutation(api.trackers.update, { guildId, bot: admin, trackerId: board._id, sounds: [] });
  expect(every.sounds).toEqual([]);
  await expect(
    t.mutation(api.trackers.update, { guildId, bot: admin, trackerId: board._id, sounds: [{ id: "x", name: "x" }] }),
  ).rejects.toThrow(/isn't a soundboard sound/);
});

test("soundboard trackers don't announce or take access rules", async () => {
  const t = newBackend();
  const guildId = await addGuild(t);
  const board = await t.mutation(api.trackers.create, { guildId, bot: admin, kind: "soundboard", name: "DJ", voiceSeat: "busiest" });
  const updated = await t.mutation(api.trackers.update, {
    guildId,
    bot: admin,
    trackerId: board._id,
    access: "roles",
    announce: { channelId: "123456789012345679", template: "{emoji} {target}", ping: false },
  });
  expect(updated).toMatchObject({ access: "everyone", announce: null });
});

test("past sounds can't be counted: Discord keeps no history", async () => {
  const t = newBackend();
  const guildId = await addGuild(t);
  const board = await t.mutation(api.trackers.create, { guildId, bot: admin, kind: "soundboard", name: "DJ", voiceSeat: "busiest" });
  await expect(
    t.mutation(api.backfill.start, { guildId, bot: admin, trackerId: board._id, range: "30d" }),
  ).rejects.toThrow(/no past ones/);
});

test("the bot gets each tracker's channels, to know where to listen", async () => {
  const t = newBackend();
  const guildId = await addGuild(t);
  await t.mutation(api.trackers.create, {
    guildId,
    bot: admin,
    kind: "soundboard",
    voiceSeat: "busiest",
    name: "DJ",
    channelMode: "except",
    channelIds: [OTHER_VOICE],
  });
  const live = await t.query(api.trackers.liveForBot, { secret: SECRET });
  expect(live[0].trackers[0]).toMatchObject({ kind: "soundboard", channelMode: "except", channelIds: [OTHER_VOICE] });
});

test("a new soundboard tracker needs a voice channel to sit in, or to follow the busiest", async () => {
  const t = newBackend();
  const guildId = await addGuild(t);
  await expect(
    t.mutation(api.trackers.create, { guildId, bot: admin, kind: "soundboard", name: "DJ" }),
  ).rejects.toThrow(/Pick a voice channel/);
  await expect(
    t.mutation(api.trackers.create, {
      guildId,
      bot: admin,
      kind: "soundboard",
      name: "DJ",
      voiceSeat: { channelId: "general" },
    }),
  ).rejects.toThrow(/isn't a voice channel/);
  const seated = await t.mutation(api.trackers.create, {
    guildId,
    bot: admin,
    kind: "soundboard",
    name: "DJ",
    voiceSeat: { channelId: VOICE },
  });
  expect(seated.voiceSeat).toEqual({ channelId: VOICE });
  const busiest = await t.mutation(api.trackers.update, {
    guildId,
    bot: admin,
    trackerId: seated._id,
    voiceSeat: "busiest",
  });
  expect(busiest.voiceSeat).toBe("busiest");
  const moved = await t.mutation(api.trackers.update, {
    guildId,
    bot: admin,
    trackerId: seated._id,
    voiceSeat: { channelId: OTHER_VOICE },
  });
  expect(moved.voiceSeat).toEqual({ channelId: OTHER_VOICE });
  const live = await t.query(api.trackers.liveForBot, { secret: SECRET });
  expect(live[0].trackers[0].voiceSeat).toEqual({ channelId: OTHER_VOICE });
});

test("other kinds have no voice seat, and ignore one", async () => {
  const t = newBackend();
  const guildId = await addGuild(t);
  const kudos = await t.mutation(api.trackers.create, {
    guildId,
    bot: admin,
    name: "Kudos",
    emoji: "🙌",
    voiceSeat: { channelId: VOICE },
  });
  expect(kudos.voiceSeat).toBeNull();
  const updated = await t.mutation(api.trackers.update, {
    guildId,
    bot: admin,
    trackerId: kudos._id,
    voiceSeat: "busiest",
  });
  expect(updated.voiceSeat).toBeNull();
});

test("soundboard leaderboards break each person's plays down by sound", async () => {
  const t = newBackend();
  const guildId = await addGuild(t);
  await t.mutation(api.trackers.create, { guildId, bot: admin, kind: "soundboard", name: "DJ", voiceSeat: "busiest" });
  for (let i = 0; i < 3; i++) await play(t, guildId, AIRHORN);
  await play(t, guildId, BRUH);
  await play(t, guildId, QUACK);
  await play(t, guildId, ELSEWHERE);
  await play(t, guildId, ELSEWHERE);
  await play(t, guildId, BRUH, "maya");
  const board = await t.query(api.leaderboards.get, { botSecret: SECRET, guildId, tracker: "dj", period: "all" });
  expect(board.entries.map((e) => [e.userId, e.count])).toEqual([
    ["sam", 7],
    ["maya", 1],
  ]);
  // Most played first, then other servers' sounds as one item, which still count in the total.
  expect(soundsOf(board.entries[0])).toEqual([
    { id: AIRHORN, name: "airhorn", emoji: "📯", count: 3 },
    { id: BRUH, name: "bruh", emoji: "😐", count: 1 },
    { id: QUACK, name: "quack", count: 1 },
    { id: "other", name: "Sounds from other servers", count: 2 },
  ]);
  expect(soundsOf(board.entries[1])).toEqual([{ id: BRUH, name: "bruh", emoji: "😐", count: 1 }]);
  // Renamed sounds show their newest name.
  await t.mutation(api.trackers.recordSound, {
    secret: SECRET,
    guildId,
    channelId: VOICE,
    soundId: BRUH,
    sound: { name: "bruh moment", emoji: "😐" },
    player: { userId: "maya", username: "maya", displayName: "maya" },
  });
  const renamed = await t.query(api.leaderboards.get, { botSecret: SECRET, guildId, tracker: "dj", period: "all" });
  expect(soundsOf(renamed.entries.find((e) => e.userId === "maya"))).toEqual([
    { id: BRUH, name: "bruh moment", emoji: "😐", count: 2 },
  ]);
  // Only one row per sound, however often it's played.
  const names = await t.run((ctx) => ctx.db.query("soundboardSounds").collect());
  expect(names.map((n) => n.soundId).sort()).toEqual([AIRHORN, BRUH, QUACK].sort());
});

test("recounting a soundboard tracker keeps the sound breakdown", async () => {
  vi.useFakeTimers();
  try {
    const t = newBackend();
    const guildId = await addGuild(t);
    const board = await t.mutation(api.trackers.create, {
      guildId,
      bot: admin,
      kind: "soundboard",
      name: "DJ",
      voiceSeat: "busiest",
    });
    await play(t, guildId, AIRHORN);
    await play(t, guildId, ELSEWHERE);
    await t.mutation(internal.trackers.rebuildGuild, { guildId });
    await t.finishAllScheduledFunctions(vi.runAllTimers);
    const row = await allTime(t, board._id, "sam");
    expect(row?.count).toBe(2);
    expect(row?.sounds?.sort((a, b) => a.id.localeCompare(b.id))).toEqual([
      { id: AIRHORN, count: 1 },
      { id: "other", count: 1 },
    ]);
  } finally {
    vi.useRealTimers();
  }
});

const topSounds = (t: Backend, guildId: string, period: "all" | "week" = "all") =>
  t.query(api.leaderboards.get, { botSecret: SECRET, guildId, tracker: "dj", period, view: "sounds" });

test("Top sounds ranks sounds by plays and names who played each one", async () => {
  const t = newBackend();
  const guildId = await addGuild(t);
  await t.mutation(api.trackers.create, { guildId, bot: admin, kind: "soundboard", name: "DJ", voiceSeat: "busiest" });
  for (const who of ["sam", "sam", "sam", "maya", "maya", "lee", "kai"]) await play(t, guildId, AIRHORN, who);
  await play(t, guildId, BRUH, "maya");
  await play(t, guildId, BRUH, "sam");
  await play(t, guildId, ELSEWHERE, "lee");

  const board = await topSounds(t, guildId);
  expect(board.view).toBe("sounds");
  expect(board.tracker.showTopSounds).toBe(true);
  expect(board.entries).toEqual([]);
  expect(board.sounds?.map((s) => [s.rank, s.name, s.count])).toEqual([
    [1, "airhorn", 7],
    [2, "bruh", 2],
    [3, "Sounds from other servers", 1],
  ]);
  expect(board.sounds?.[0].emoji).toBe("📯");
  // Most plays first, and at most three people named (lee and kai tie for third).
  const players = board.sounds![0].players;
  expect(players.slice(0, 2).map((p) => [p.userId, p.count])).toEqual([
    ["sam", 3],
    ["maya", 2],
  ]);
  expect(players).toHaveLength(3);
  expect(board.sounds?.[1].players.map((p) => p.userId).sort()).toEqual(["maya", "sam"]);
});

test("Top sounds counts each period, and leaves out people who hide themselves", async () => {
  const t = newBackend();
  const guildId = await addGuild(t);
  await t.mutation(api.trackers.create, { guildId, bot: admin, kind: "soundboard", name: "DJ", voiceSeat: "busiest" });
  await play(t, guildId, AIRHORN, "sam");
  await play(t, guildId, AIRHORN, "maya");
  await t.run((ctx) => ctx.db.insert("users", { discordId: "maya", name: "maya", username: "maya", avatarUrl: "", hideFromLeaderboards: true }));
  for (const period of ["all", "week"] as const) {
    const board = await topSounds(t, guildId, period);
    expect(board.sounds?.[0].count).toBe(2);
    expect(board.sounds?.[0].players.map((p) => p.userId)).toEqual(["sam"]);
  }
});

test("Top sounds is only there for soundboard trackers, and a recount keeps it", async () => {
  vi.useFakeTimers();
  try {
    const t = newBackend();
    const guildId = await addGuild(t);
    await t.mutation(api.trackers.create, { guildId, bot: admin, kind: "soundboard", name: "DJ", voiceSeat: "busiest" });
    await t.mutation(api.trackers.create, { guildId, bot: admin, kind: "reaction", name: "Kudos", emoji: "🙌" });
    await play(t, guildId, AIRHORN, "sam");
    await play(t, guildId, AIRHORN, "maya");
    await t.mutation(internal.trackers.rebuildGuild, { guildId });
    await t.finishAllScheduledFunctions(vi.runAllTimers);
    const board = await topSounds(t, guildId);
    expect(board.sounds?.map((s) => [s.name, s.count])).toEqual([["airhorn", 2]]);
    expect(board.sounds?.[0].players).toHaveLength(2);

    const other = await t.query(api.leaderboards.get, {
      botSecret: SECRET,
      guildId,
      tracker: "kudos",
      period: "all",
      view: "sounds",
    });
    expect(other.view).toBe("top");
    expect(other.sounds).toBeNull();
  } finally {
    vi.useRealTimers();
  }
});

test("deleting a soundboard tracker deletes its sound boards", async () => {
  vi.useFakeTimers();
  try {
    const t = newBackend();
    const guildId = await addGuild(t);
    const board = await t.mutation(api.trackers.create, { guildId, bot: admin, kind: "soundboard", name: "DJ", voiceSeat: "busiest" });
    await play(t, guildId, AIRHORN);
    await t.mutation(api.trackers.remove, { guildId, bot: admin, trackerId: board._id });
    await t.finishAllScheduledFunctions(vi.runAllTimers);
    expect(await t.run((ctx) => ctx.db.query("trackerSoundTotals").collect())).toEqual([]);
    expect(await t.run((ctx) => ctx.db.query("trackerSoundPlayers").collect())).toEqual([]);
  } finally {
    vi.useRealTimers();
  }
});

test("Discord's sounds become picker entries, keeping unicode emoji only", () => {
  expect(toSound({ name: "airhorn", sound_id: 2, emoji_name: "📯" }, false)).toEqual({
    id: "2",
    name: "airhorn",
    emoji: "📯",
    server: false,
  });
  expect(toSound({ name: "bruh", sound_id: BRUH, emoji_id: "5", emoji_name: "bruhface" }, true)).toEqual({
    id: BRUH,
    name: "bruh",
    server: true,
  });
});
