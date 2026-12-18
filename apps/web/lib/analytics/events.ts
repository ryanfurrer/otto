/**
 * Every custom event the dashboard sends to PostHog, with its properties.
 *
 * Properties describe what kind of thing happened, never who or where: no
 * server names or ids, no channel or role names, no message text, no Discord
 * usernames. Counts and fixed choices (a tracker's kind, a summary's
 * frequency) are fine. Add new events here so the list stays in one place,
 * and add them to "What's collected" in docs/analytics.md.
 */
export type AnalyticsEvents = {
  /** The "Add Otto" button sent someone to Discord. `for_server`: a specific server was picked first. */
  add_otto_clicked: { for_server: boolean }
  /** A manager created a tracker. */
  tracker_created: { kind: "reaction" | "phrase" }
  /** A manager added a live alert (not an edit of one). */
  live_alert_added: { platform: "twitch" | "youtube"; ping_roles: number }
  /** A manager added a scheduled summary (not an edit of one). */
  summary_scheduled: { frequency: "daily" | "weekly"; post_channels: number }
  /** Someone sent feedback from the account menu. */
  feedback_sent: { kind: "idea" | "bug" | "other" }
  /** Ask Otto: a conversation started. Not sent yet: the Ask Otto page (PR #44) isn't merged. */
  ask_otto_started: Record<string, never>
  /** Ask Otto: a draft it made was saved. Not sent yet, as above. */
  ask_otto_saved: { result: "tracker" | "live_alert" | "summary" | "saved_reply" }
}

export type AnalyticsEvent = keyof AnalyticsEvents
