import { expect, test, vi } from "vitest";
import { internal } from "./_generated/api";
import { DEFAULT_RESCIND_TEMPLATE } from "./lib/announce";
import { LEGACY_RESCIND_TEMPLATE } from "./rescindWording";
import { newBackend } from "./test.setup";

type Backend = ReturnType<typeof newBackend>;

async function addTracker(t: Backend, key: string, announce?: { rescindTemplate?: string }) {
  return await t.run((ctx) =>
    ctx.db.insert("trackers", {
      guildId: "guild-1",
      key,
      name: key,
      kind: "reaction",
      emoji: "🚩",
      emojiDisplay: "🚩",
      access: "everyone",
      roleIds: [],
      allowSelf: false,
      ...(announce ? { announce: { channelId: "c", ping: false, template: "{emoji} {name}", ...announce } } : {}),
      enabled: true,
      createdAt: 0,
    }),
  );
}

const storedAnnounce = (t: Backend, id: Awaited<ReturnType<typeof addTracker>>) =>
  t.run(async (ctx) => (await ctx.db.get(id))?.announce);

test("the old default is cleared, so the tracker follows the new default", async () => {
  const t = newBackend();
  const legacy = await addTracker(t, "legacy", { rescindTemplate: LEGACY_RESCIND_TEMPLATE });

  await t.mutation(internal.rescindWording.run, {});

  expect(await storedAnnounce(t, legacy)).toEqual({ channelId: "c", ping: false, template: "{emoji} {name}" });
  expect(DEFAULT_RESCIND_TEMPLATE).not.toBe(LEGACY_RESCIND_TEMPLATE);
});

test("text a manager wrote, and trackers with nothing stored, stay as they are", async () => {
  const t = newBackend();
  const custom = await addTracker(t, "custom", { rescindTemplate: "{reactor} un-reacted" });
  const unset = await addTracker(t, "unset", {});
  const none = await addTracker(t, "none");

  await t.mutation(internal.rescindWording.run, {});

  expect((await storedAnnounce(t, custom))?.rescindTemplate).toBe("{reactor} un-reacted");
  expect((await storedAnnounce(t, unset))?.rescindTemplate).toBeUndefined();
  expect(await storedAnnounce(t, none)).toBeNull();
});

test("a dry run counts what would change and changes nothing", async () => {
  const t = newBackend();
  const legacy = await addTracker(t, "legacy", { rescindTemplate: LEGACY_RESCIND_TEMPLATE });
  await addTracker(t, "custom", { rescindTemplate: "{reactor} un-reacted" });

  const result = await t.mutation(internal.rescindWording.run, { dryRun: true });

  expect(result).toEqual({ seen: 2, changed: 1, isDone: true });
  expect((await storedAnnounce(t, legacy))?.rescindTemplate).toBe(LEGACY_RESCIND_TEMPLATE);
});

test("it walks every page and clears the old default on each", async () => {
  vi.useFakeTimers();
  const t = newBackend();
  const ids = [];
  for (let i = 0; i < 5; i++) ids.push(await addTracker(t, `t${i}`, { rescindTemplate: LEGACY_RESCIND_TEMPLATE }));

  await t.mutation(internal.rescindWording.run, { numItems: 2 });
  await t.finishAllScheduledFunctions(vi.runAllTimers);

  for (const id of ids) expect((await storedAnnounce(t, id))?.rescindTemplate).toBeUndefined();
  vi.useRealTimers();
});
