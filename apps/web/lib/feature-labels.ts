/**
 * Display names for the feature ids the backend counts with `countUse` (staff Usage)
 * and rates (staff Ratings). Add a new id here when the backend starts counting it.
 */
export const FEATURE_LABELS: Record<string, string> = {
  summary: "Summary",
  "scheduled summary": "Scheduled summary",
  "ai suggestion": "AI suggestion",
  "ask otto": "Ask Otto",
  "ai answer": "AI answer",
  feedback: "Feedback",
  reminder: "Reminder",
  "saved reply": "Saved reply",
  "member reply": "Member reply",
  "chat reply": "Any-message reply",
  save: "Saved message",
  "live alert": "Live alert",
}

/** A feature's display name. An id that isn't in the map yet shows with a capital first letter. */
export function featureLabel(feature: string) {
  return FEATURE_LABELS[feature] ?? feature.charAt(0).toUpperCase() + feature.slice(1)
}
