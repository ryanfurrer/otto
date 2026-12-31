import { REPLY_LIMITS } from "@repo/backend/convex/lib/replies"
import { describe, expect, test } from "vitest"

import { BLANK_DRAFT, type Draft } from "./reply-fields"
import { autoName, missingFrom } from "./reply-summary"

const JUNO = { userId: "1", name: "Juno" } as Draft["members"][number]
const draft = (changes: Partial<Draft>): Draft => ({
  ...BLANK_DRAFT,
  triggers: ["rules"],
  reply: "Be kind.",
  ...changes,
})

describe("missingFrom", () => {
  test.each<[string, Partial<Draft>, string | null]>([
    ["a phrase and a reply are enough", {}, null],
    ["a phrase is needed", { triggers: [] }, "Add a phrase to listen for."],
    ["a reply is needed", { reply: "  " }, "Write what Otto replies."],
    ["chosen members need someone", { who: "members" }, "Choose at least one member."],
    ["chosen members can say anything to Otto", { who: "members", members: [JUNO], triggers: [] }, null],
    [
      "chosen members still need a phrase when Otto listens to any message",
      { who: "members", members: [JUNO], triggers: [], listens: "any" },
      "Add a phrase to listen for.",
    ],
    ["only some channels needs a channel", { listens: "any", channelMode: "only" }, "Choose at least one channel."],
    [
      "a variation that isn't on show can be too long",
      { alternatives: ["Fine.", "x".repeat(REPLY_LIMITS.reply + 1)] },
      "Reply 3 is too long for Discord.",
    ],
  ])("%s", (_name, changes, expected) => {
    expect(missingFrom(draft(changes))).toBe(expected)
  })
})

describe("autoName", () => {
  test("every reply that can be saved gets a name that fits", () => {
    expect(autoName(draft({ triggers: ["artist role", "art"] }))).toBe("Artist role")
    expect(autoName(draft({ who: "members", members: [JUNO], triggers: [] }))).toBe("For Juno")
    expect(autoName(draft({ triggers: ["x".repeat(REPLY_LIMITS.trigger)] })).length).toBe(REPLY_LIMITS.name)
  })
})
