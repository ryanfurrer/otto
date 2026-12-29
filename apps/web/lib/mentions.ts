/** Text from the backend can store Discord mentions (<#channel>, <@&role>), which only Discord shows as names; swap them in. */
export function nameMentions(
  text: string,
  names: { channelName: (id: string) => string; roleName: (id: string) => string }
) {
  return text
    .replace(/<#(\d+)>/g, (_, id: string) => names.channelName(id))
    .replace(/<@&(\d+)>/g, (_, id: string) => names.roleName(id))
}
