import type { AnalyticsEvents } from "./events"

type SettingChanged = AnalyticsEvents["setting_changed"]

/** A fixed choice, like "monday" or "members": short and lowercase, never a name, a timezone or free text. */
const CHOICE = /^[a-z][a-z0-9_-]{0,23}$/

/** Settings people write in their own words. One short word would look like a fixed choice. */
const FREE_TEXT = new Set(["personalityNotes"])

/**
 * The `setting_changed` events for a save. A switch sends `on`, a fixed choice
 * sends `choice`, and anything else (a timezone, a list of roles, text) sends
 * only the setting's key.
 */
export function settingEvents(area: SettingChanged["area"], changes: Record<string, unknown>): SettingChanged[] {
  return Object.entries(changes).map(([setting, value]) => {
    if (typeof value === "boolean") return { area, setting, on: value }
    if (typeof value === "string" && !FREE_TEXT.has(setting) && CHOICE.test(value)) return { area, setting, choice: value }
    return { area, setting }
  })
}
