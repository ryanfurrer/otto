/**
 * "@Otto make/create/add …" goes through the real mention order (features/index.ts),
 * so a setup trigger can't take messages meant for feedback, reminders, summaries or help.
 */
import { describe, expect, test } from "vitest";
import { routeMention } from "../../core/addressed";
import { features } from "../index";

const commands = features.flatMap((f) => f.mentions ?? []);

function routeOf(text: string, how: "mention" | "reply" = "mention") {
  const route = routeMention({ how, text, startsWithMention: true, asksMidMessage: false }, commands);
  if (!route) return null;
  return route.command ? route.command.name : route.fallback ? "fallback" : null;
}

describe("starts Ask Otto", () => {
  test.each([
    "set up a tracker for 🔥 reactions",
    "make a tracker for 🔥 reactions",
    "create a live alert for twitch.tv/ninja",
    "add a daily summary of #general",
    "please make a gg counter",
    "can you create a stream alert for my channel?",
    "help me add a weekly summary",
    "help me make a tracker",
    "add a summary of #general every Monday",
  ])("%s", (text) => {
    expect(routeOf(text)).toBe("set up");
  });

  test("a reply to Otto that asks for one", () => {
    expect(routeOf("make a tracker for kudos", "reply")).toBe("set up");
  });
});

describe("still goes where it went before", () => {
  test.each([
    ["add this as a bug", "feedback"],
    ["add that to feedback", "feedback"],
    ["bug: add a tracker is broken", "feedback"],
    ["idea: add a birthday tracker", "feedback"],
    ["we should add a tracker for voice time", "suggestion"],
    ["you should make a summary command", "suggestion"],
    ["remind me to add a tracker tomorrow", "remind"],
    ["make a summary", "summarize"],
    ["make a summary of the last hour", "summarize"],
    ["create a summary of each person's messages", "summarize"],
    ["add a summary of this channel", "summarize"],
    ["help", "help"],
  ])("%s", (text, name) => {
    expect(routeOf(text)).toBe(name);
  });

  test.each([
    "add me to the list",
    "add me to the kudos tracker",
    "can you add me to the tracker?",
    "add 🔥 to the kudos tracker",
    "add #general to the gg tracker",
    "add a role to the tracker",
    "make it a tracker",
    "add a reminder",
    "create a poll",
    "make a tracker feature for voice",
    "add tracker support",
  ])("not a setup: %s", (text) => {
    expect(routeOf(text)).not.toBe("set up");
  });
});
