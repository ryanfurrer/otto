/** Audit log actions in words. */
export const ACTION_LABELS: Record<string, string> = {
  "settings.update": "Changed settings",
  "tracker.create": "Created a tracker",
  "tracker.update": "Edited a tracker",
  "tracker.delete": "Deleted a tracker",
  "tracker.backfill": "Counted past messages",
  "stream.add": "Added a live alert",
  "stream.update": "Edited a live alert",
  "stream.remove": "Removed a live alert",
  "stream.moveAll": "Moved live alerts",
  "summary.schedule.create": "Scheduled a summary",
  "summary.schedule.update": "Edited a scheduled summary",
  "summary.schedule.pause": "Turned off a scheduled summary",
  "summary.schedule.resume": "Turned on a scheduled summary",
  "summary.schedule.delete": "Removed a scheduled summary",
  "reply.create": "Added a saved reply",
  "reply.update": "Edited a saved reply",
  "reply.enable": "Turned on a saved reply",
  "reply.disable": "Turned off a saved reply",
  "reply.delete": "Deleted a saved reply",
  "guild.remove": "Removed Otto",
  "guild.removeAndDelete": "Removed Otto and deleted data",
  "guild.deleteData": "Deleted server data",
  "guild.restoreData": "Restored server data",
  "limit.update": "Changed a limit",
}

export function actionLabel(action: string) {
  return ACTION_LABELS[action] ?? action
}

/** Audit details store Discord mentions (<#channel>, <@&role>); swap in names. */
export function auditDetails(
  details: string,
  names: { channelName: (id: string) => string; roleName: (id: string) => string }
) {
  return details
    .replace(/<#(\d+)>/g, (_, id: string) => names.channelName(id))
    .replace(/<@&(\d+)>/g, (_, id: string) => names.roleName(id))
}
