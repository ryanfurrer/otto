import type { Infer } from "convex/values"
import type { vTrackerKind } from "@repo/backend/convex/schema"

/**
 * Every custom event the dashboard sends to PostHog, with its properties.
 * Names are snake_case `noun_verb`, like `saved_reply_created`.
 *
 * Properties describe what kind of thing happened, never who or where: no
 * server, channel, role, user or tracker ids or names, no message or reply
 * text, no Discord usernames, no emails. Counts, on/off and fixed choices (a
 * tracker's kind, a summary's frequency, a setting's key) are fine. Add new
 * events here so the list stays in one place, and add them to "What's
 * collected" in docs/analytics.md.
 */
export type AnalyticsEvents = {
  // Getting started
  /** The "Add Otto" button sent someone to Discord. `for_server`: a specific server was picked first. */
  add_otto_clicked: { for_server: boolean }
  /** Otto finished joining a server it was just added to. */
  otto_added: Empty
  /** Someone shared their server list from Discord, to see where they can add Otto. */
  server_list_shared: Empty
  /** Someone started Discord sign-in. `from`: the sign-in card, the sign-in menu or the Server Hub. */
  sign_in_started: { from: "card" | "menu" | "hub" }
  /** Someone signed in with an email and password (Otto staff). Discord sign-ins are counted at the start. */
  sign_in_completed: { method: "password" }
  /** Someone signed out, from the account menu or the command palette. */
  sign_out_completed: { from: "menu" | "palette" }

  // Everywhere
  /** Something was picked in the command palette. `group`: its heading, like "Pages" or "Create". */
  command_palette_used: { group: string }
  /** A signed-in person changed the theme on this device. */
  theme_changed: { theme: "system" | "light" | "dark" }
  /** Someone sent feedback from the account menu. */
  feedback_sent: { kind: "idea" | "improvement" | "bug" | "other" }
  /**
   * A switch or choice on a settings page was changed. `area`: a server's Settings or Access pages, or the
   * member area's settings. `setting`: its key. `on`: for switches. `choice`: for fixed choices like a
   * week start. Free values (a timezone, roles) send neither.
   */
  setting_changed: { area: "server" | "account"; setting: string; on?: boolean; choice?: string }

  // Server Hub
  /** A Server Hub link was copied. `with_tracker`: the link opens on one tracker. */
  server_hub_link_copied: { with_tracker: boolean }
  /** Someone asked the Server Hub to check again whether they're in the server. */
  server_hub_access_checked: Empty
  /** A server was starred or unstarred. */
  server_favorite_toggled: { on: boolean }

  // Trackers
  /** A manager created a tracker. */
  tracker_created: { kind: Infer<typeof vTrackerKind> }
  /** A manager saved changes to a tracker. `fields`: which settings changed, comma-separated keys. */
  tracker_edited: { fields: string }
  /** A manager turned a tracker on or off. */
  tracker_toggled: { on: boolean }
  /** A manager deleted a tracker. */
  tracker_deleted: Empty
  /** A manager created a matchup. `weighted`: one side counts for more. */
  matchup_created: { weighted: boolean }
  /** A manager saved changes to a matchup. */
  matchup_edited: { weighted: boolean }
  /** A manager turned a matchup on or off. */
  matchup_toggled: { on: boolean }
  /** A manager deleted a matchup. */
  matchup_deleted: Empty
  /** Claude wrote a tracker's description. */
  tracker_description_generated: Empty
  /** A manager started counting a tracker's past messages. */
  backfill_started: { range: "30d" | "90d" | "1y" | "all" }
  /** A manager stopped a backfill. */
  backfill_cancelled: Empty

  // Saved replies
  /** A manager added a saved reply. */
  saved_reply_created: { triggers: number; any_message: boolean }
  /** A manager saved changes to a saved reply. */
  saved_reply_edited: { triggers: number; any_message: boolean }
  /** A manager turned a saved reply on or off. */
  saved_reply_toggled: { on: boolean }
  /** A manager deleted a saved reply. */
  saved_reply_deleted: Empty
  /** Claude suggested trigger phrases for a saved reply. */
  saved_reply_triggers_suggested: { suggested: number }

  // Live alerts
  /** A manager added a live alert. */
  live_alert_added: { platform: "twitch" | "youtube"; ping_roles: number }
  /** A manager saved changes to a live alert. */
  live_alert_edited: { ping_roles: number }
  /** A manager deleted a live alert. */
  live_alert_deleted: Empty

  // Summaries
  /** A manager added a scheduled summary. */
  summary_created: { frequency: "daily" | "weekly"; post_channels: number }
  /** A manager saved changes to a scheduled summary. */
  summary_edited: { frequency: "daily" | "weekly"; post_channels: number }
  /** A manager turned a scheduled summary on or off. */
  summary_toggled: { on: boolean }
  /** A manager ran a scheduled summary now. */
  summary_run_started: Empty
  /** A manager deleted a scheduled summary. */
  summary_deleted: Empty

  // Server data
  /** A manager deleted a server's data (it can be restored for a while). */
  server_data_deleted: Empty
  /** A manager restored a server's deleted data. */
  server_data_restored: Empty
  /** A manager removed Otto from a server. `data_deleted`: its data was deleted too. */
  otto_removed: { data_deleted: boolean }

  // Member area
  /** Someone took a message off their saved board. */
  saved_message_removed: Empty

  // Otto staff
  /** Staff changed a limit. `scope`: for every server, or one. `reset`: back to the default. */
  staff_limit_changed: { limit: string; scope: "all" | "server"; reset: boolean }
  /** Staff changed the model or effort an AI feature uses. */
  staff_ai_model_changed: { feature: string; model: string; effort: string }
  /** Staff set or removed the monthly AI budget. */
  staff_ai_budget_changed: { removed: boolean }
  /** Staff added a person to Otto staff. */
  staff_member_added: Empty
  /** Staff removed a person from Otto staff. */
  staff_member_removed: Empty
  /** Staff made a new setup code for someone. */
  staff_setup_code_created: Empty
  /** Staff copied a setup code. */
  staff_setup_code_copied: Empty
  /** Staff sent a feedback note to Linear again. */
  staff_feedback_retried: Empty
  /** A staff member saved their email and password. `change`: they already had one. */
  staff_sign_in_saved: { change: boolean }

  // Ask Otto
  /** Ask Otto: a conversation started. Not sent yet: the Ask Otto page (PR #44) isn't merged. */
  ask_otto_started: Empty
  /** Ask Otto: a draft it made was saved. Not sent yet, as above. */
  ask_otto_saved: { result: "tracker" | "live_alert" | "summary" | "saved_reply" }
}

/** An event with no properties. */
type Empty = Record<string, never>

export type AnalyticsEvent = keyof AnalyticsEvents

/** The properties argument, left out for events that have none. */
export type EventArgs<E extends AnalyticsEvent> = AnalyticsEvents[E] extends Empty
  ? []
  : [properties: AnalyticsEvents[E]]

/** Every event name, for docs and tests. Kept in step with AnalyticsEvents by its type. */
export const EVENT_NAMES = Object.keys({
  add_otto_clicked: true,
  otto_added: true,
  server_list_shared: true,
  sign_in_started: true,
  sign_in_completed: true,
  sign_out_completed: true,
  command_palette_used: true,
  theme_changed: true,
  feedback_sent: true,
  setting_changed: true,
  server_hub_link_copied: true,
  server_hub_access_checked: true,
  server_favorite_toggled: true,
  tracker_created: true,
  tracker_edited: true,
  tracker_toggled: true,
  tracker_deleted: true,
  matchup_created: true,
  matchup_edited: true,
  matchup_toggled: true,
  matchup_deleted: true,
  tracker_description_generated: true,
  backfill_started: true,
  backfill_cancelled: true,
  saved_reply_created: true,
  saved_reply_edited: true,
  saved_reply_toggled: true,
  saved_reply_deleted: true,
  saved_reply_triggers_suggested: true,
  live_alert_added: true,
  live_alert_edited: true,
  live_alert_deleted: true,
  summary_created: true,
  summary_edited: true,
  summary_toggled: true,
  summary_run_started: true,
  summary_deleted: true,
  server_data_deleted: true,
  server_data_restored: true,
  otto_removed: true,
  saved_message_removed: true,
  staff_limit_changed: true,
  staff_ai_model_changed: true,
  staff_ai_budget_changed: true,
  staff_member_added: true,
  staff_member_removed: true,
  staff_setup_code_created: true,
  staff_setup_code_copied: true,
  staff_feedback_retried: true,
  staff_sign_in_saved: true,
  ask_otto_started: true,
  ask_otto_saved: true,
} satisfies Record<AnalyticsEvent, true>) as AnalyticsEvent[]
