import { describe, expect, test } from "vitest"

import { settingEvents } from "./settings"

describe("settingEvents", () => {
  test("a switch sends on or off", () => {
    expect(settingEvents("server", { aiAnswers: true })).toEqual([{ area: "server", setting: "aiAnswers", on: true }])
  })

  test("a fixed choice sends its value", () => {
    expect(settingEvents("account", { reminderConfirm: "everyone" })).toEqual([
      { area: "account", setting: "reminderConfirm", choice: "everyone" },
    ])
  })

  test("timezones, role lists, text and nulls send only the key", () => {
    expect(
      settingEvents("server", {
        timezone: "America/Chicago",
        managerRoleIds: ["123456789012345678"],
        template: "Hello there",
        reset: null,
      })
    ).toEqual([
      { area: "server", setting: "timezone" },
      { area: "server", setting: "managerRoleIds" },
      { area: "server", setting: "template" },
      { area: "server", setting: "reset" },
    ])
  })

  test("a one-word personality description never sends what was written", () => {
    expect(settingEvents("server", { personality: "savage", personalityNotes: "pirate" })).toEqual([
      { area: "server", setting: "personality", choice: "savage" },
      { area: "server", setting: "personalityNotes" },
    ])
  })
})
