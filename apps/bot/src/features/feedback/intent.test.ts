/**
 * What Otto files as feedback, what it asks about first, and what it leaves
 * to saved replies and AI answers. Text is as the router passes it: Otto's
 * mention already taken out.
 */
import { describe, expect, test } from "vitest";
import { FEEDBACK_PATTERN, guessKind, kindOf, suggestionOf } from "./intent";

function keyword(text: string) {
  const match = FEEDBACK_PATTERN.exec(text);
  return match ? { kind: kindOf(match.groups!.word), rest: match.groups!.rest } : null;
}

describe("feedback keywords", () => {
  test.each([
    ["bug: the leaderboard is empty", "bug"],
    ["idea: dark mode", "idea"],
    ["feature request: dark mode", "idea"],
    ["feat: weekly digests", "idea"],
    ["suggestion: weekly digests", "idea"],
    ["improvement: reminders should repeat", "improvement"],
    ["Improvement - faster leaderboards", "improvement"],
    ["improve the leaderboard page", "improvement"],
    ["enhancement: clearer summaries", "improvement"],
    ["enhancement request: clearer summaries", "improvement"],
    ["this is an improvement", "improvement"],
    ["I found a bug when I reset a tracker", "bug"],
    ["feedback: love it", "other"],
  ])("%s → %s", (text, kind) => {
    expect(keyword(text)?.kind).toBe(kind);
  });

  test("they have to start the message", () => {
    expect(keyword("are there any improvements planned?")).toBeNull();
    expect(keyword("what's the best bug tracker?")).toBeNull();
    expect(keyword("improvements to summaries please")).toBeNull();
  });

  test("the text after a separator is the note", () => {
    expect(keyword("improvement: reminders should repeat")?.rest).toBe("reminders should repeat");
  });
});

describe("suggestions in plain words", () => {
  test.each([
    // The ones Otto missed (FB-91).
    "we should add an 'improvement' type for feedback",
    "we should add an 'improvement' feature request recognizer",
    "We should have a weekly leaderboard post",
    "you should add dark mode",
    "you guys should really add a way to export",
    "Otto should support threads",
    "it would be nice if reminders could repeat",
    "it’d be cool to see streaks",
    "would be great if summaries had links",
    "wouldn't it be nice if Otto tracked voice time",
    "I wish Otto could post birthdays",
    "I'd love to be able to pick my own emoji",
    "what if Otto could post a weekly recap",
    "how about adding a birthday tracker",
    "there should be a way to hide myself from leaderboards",
    "hey, also i think we should add polls",
  ])("asks first: %s", (text) => {
    expect(suggestionOf(text)).toMatchObject({ sure: true });
  });

  test.each([
    "can you add dark mode?",
    "could Otto support threads",
    "please add a birthday tracker",
    "is it possible you could add polls?",
    "add support for YouTube Shorts",
  ])("answers first, then offers: %s", (text) => {
    expect(suggestionOf(text)).toMatchObject({ sure: false });
  });

  test.each([
    "how do I make a tracker?",
    "what's on the leaderboard this week",
    "who has the most kudos?",
    "can you add me to the kudos leaderboard?",
    "please add that to my reminders",
    "can you summarize the last hour",
    "remind me in 2 hours to stretch",
    "is there a way to see my points?",
    "what should we add to the server?",
    "we should play valorant tonight",
    "you should know this one",
    "what can you do",
  ])("leaves questions and requests alone: %s", (text) => {
    expect(suggestionOf(text)).toBeNull();
  });
});

describe("idea or improvement", () => {
  test.each([
    ["we should add polls", "idea"],
    ["we should add an 'improvement' type for feedback", "idea"],
    ['we should add an "improvement" feature request recognizer', "idea"],
    ["it would be nice if the leaderboard loaded faster", "improvement"],
    ["you should make reminders easier to set", "improvement"],
    ["we should change how summaries look", "improvement"],
    ["I wish Otto could improve its summaries", "improvement"],
  ])("%s → %s", (text, kind) => {
    expect(guessKind(text)).toBe(kind);
  });
});
