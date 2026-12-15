/** Audit log actions in words. */
export const ACTION_LABELS: Record<string, string> = {
  "settings.update": "Changed settings",
  "tracker.create": "Created tracker",
  "tracker.update": "Edited tracker",
  "tracker.delete": "Deleted tracker",
  "tracker.backfill": "Counted past messages",
  "stream.add": "Added live alert",
  "stream.update": "Edited live alert",
  "stream.remove": "Removed live alert",
  "guild.remove": "Removed Otto",
  "guild.removeAndDelete": "Removed Otto and deleted data",
  "guild.deleteData": "Deleted server data",
  "guild.restoreData": "Restored server data",
}

export function actionLabel(action: string) {
  return ACTION_LABELS[action] ?? action
}
