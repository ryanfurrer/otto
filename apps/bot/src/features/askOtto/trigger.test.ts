/** Which "@Otto …" messages start Ask Otto (the mention is already taken out). */
import { describe, expect, test } from "vitest";
import { setupRequest, threadName } from "./trigger";

describe("setupRequest", () => {
  test.each([
    ["set up a tracker for 🔥 reactions", "a tracker for 🔥 reactions"],
    ["Set up a live alert for twitch.tv/ninja", "a live alert for twitch.tv/ninja"],
    ["setup a daily summary of #general", "a daily summary of #general"],
    ["set-up a gg counter", "a gg counter"],
    ["set up: a kudos tracker", "a kudos tracker"],
    ["please set up a tracker", "a tracker"],
    ["can you set up a tracker for thanks?", "a tracker for thanks"],
    ["could you please set up live alerts", "live alerts"],
    ["help me set up a summary", "a summary"],
    ["hey, set up a tracker", "a tracker"],
  ])("%s", (text, details) => {
    expect(setupRequest(text)).toEqual({ request: text, details, setUp: true });
  });

  test.each([
    ["make a tracker for 🔥 reactions", "a tracker for 🔥 reactions"],
    ["Create a live alert for twitch.tv/ninja", "a live alert for twitch.tv/ninja"],
    ["add a stream alert for youtube.com/@otto", "a stream alert for youtube.com/@otto"],
    ["add live alerts for my channel", "live alerts for my channel"],
    ["add a go-live alert", "a go-live alert"],
    ["make a gg counter", "a gg counter"],
    ["make me a kudos tracker", "me a kudos tracker"],
    ["create a new 🔥 reaction tracker", "a new 🔥 reaction tracker"],
    ["add trackers for thanks and gg", "trackers for thanks and gg"],
    ["add a daily summary of #general", "a daily summary of #general"],
    ["create a weekly summary", "a weekly summary"],
    ["add a summary of #general every Monday", "a summary of #general every Monday"],
    ["make a scheduled summary", "a scheduled summary"],
    ["please make a tracker", "a tracker"],
    ["can you create a live alert?", "a live alert"],
    ["could you please add a tracker for thanks", "a tracker for thanks"],
    ["help me make a tracker", "a tracker"],
    ["help me add a weekly summary", "a weekly summary"],
  ])("%s", (text, details) => {
    expect(setupRequest(text)).toEqual({ request: text, details, setUp: false });
  });

  test("the whole message goes to Otto, with spaces tidied", () => {
    expect(setupRequest("  set up   a tracker\nfor 🔥 ")).toEqual({
      request: "set up a tracker for 🔥",
      details: "a tracker for 🔥",
      setUp: true,
    });
  });

  test("only saying set up has no details", () => {
    expect(setupRequest("set up")).toEqual({ request: "set up", details: "", setUp: true });
    expect(setupRequest("setup?")).toEqual({ request: "setup?", details: "", setUp: true });
  });

  test.each([
    "how do I set up a tracker?",
    "what's the setup here",
    "setups are hard",
    "settings",
    "set a reminder",
    "remind me to set up the stream",
    "summarize",
    "help",
    "bug: set up is broken",
    "",
    // Make, create and add only start one for a tracker, a live alert or a scheduled summary.
    "add me to the list",
    "add me to the kudos tracker",
    "can you add me to the tracker?",
    "add this as a bug",
    "add it to the tracker",
    "add 🔥 to the kudos tracker",
    "add a role to the tracker",
    "add #general to the daily summary",
    "make it a tracker",
    "add a reminder",
    "create a poll",
    "make a leaderboard",
    "add an alert",
    "make a tracker feature for voice",
    "add tracker support",
    "add a summary command",
    // A summary right now, not on a schedule.
    "make a summary",
    "create a summary of the last hour",
    "make a summary of each person's messages",
    "add a summary of everything",
    "makes a tracker",
    "how do I make a tracker?",
    "we should add a tracker for voice time",
  ])("not a setup request: %s", (text) => {
    expect(setupRequest(text)).toBeNull();
  });
});

describe("threadName", () => {
  test.each([
    ["set up a tracker for 🔥 reactions", "Set up a tracker with Otto"],
    ["set up something that counts gg", "Set up a tracker with Otto"],
    ["set up a live alert for twitch.tv/ninja", "Set up a live alert with Otto"],
    ["set up alerts when I go live", "Set up a live alert with Otto"],
    ["set up a weekly summary of #general", "Set up a summary with Otto"],
    ["set up something fun", "Set up with Otto"],
  ])("%s", (request, name) => {
    expect(threadName(request)).toBe(name);
  });
});
