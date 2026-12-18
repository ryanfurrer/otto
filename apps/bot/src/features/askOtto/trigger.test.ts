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
    expect(setupRequest(text)).toEqual({ request: text, details });
  });

  test("the whole message goes to Otto, with spaces tidied", () => {
    expect(setupRequest("  set up   a tracker\nfor 🔥 ")).toEqual({
      request: "set up a tracker for 🔥",
      details: "a tracker for 🔥",
    });
  });

  test("only saying set up has no details", () => {
    expect(setupRequest("set up")).toEqual({ request: "set up", details: "" });
    expect(setupRequest("setup?")).toEqual({ request: "setup?", details: "" });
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
