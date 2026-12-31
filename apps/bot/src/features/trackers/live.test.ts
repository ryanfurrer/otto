import { expect, test, vi } from "vitest";
import type { LiveGuild } from "./live";

let deliver: (guilds: LiveGuild[]) => void;
vi.mock("../../core/convex", () => ({
  api: { trackers: { liveForBot: "liveForBot" } },
  secret: () => "secret",
  convexLive: () => ({
    onUpdate: (_query: unknown, _args: unknown, listener: typeof deliver) => {
      deliver = listener;
    },
  }),
}));

test("a feature that starts watching after the trackers arrived still gets them", async () => {
  const { watchTrackers } = await import("./live");
  const guilds: LiveGuild[] = [{ guildId: "1", trackers: [] }];
  watchTrackers(() => {});
  deliver(guilds);

  const late = vi.fn();
  watchTrackers(late);
  expect(late).toHaveBeenCalledExactlyOnceWith(guilds);
});
