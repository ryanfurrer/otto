import { chanceLabel, cooldownLabel, inARowLabel, REPLY_LIMITS } from "@repo/backend/convex/lib/replies"

import type { Draft } from "./reply-fields"

/** What still has to be filled in before a reply can be saved, or null. */
export function missingFrom(draft: Draft): string | null {
  const texts = [draft.reply, ...draft.alternatives]
  return (
    missingMembers(draft) ??
    missingChannels(draft) ??
    (draft.triggers.length === 0 && needsPhrase(draft) ? "Add a phrase to listen for." : null) ??
    (draft.reply.trim() ? null : "Write what Otto replies.") ??
    tooLong(texts)
  )
}

function tooLong(texts: string[]) {
  const index = texts.findIndex((text) => text.length > REPLY_LIMITS.reply)
  if (index === -1) return null
  return texts.length > 1 ? `Reply ${index + 1} is too long for Discord.` : "The reply is too long for Discord."
}

/** A reply to anything chosen members say to Otto is the one kind that works without a phrase. */
const needsPhrase = (draft: Draft) => draft.who === "anyone" || draft.listens === "any"

export const missingMembers = (draft: Draft) =>
  draft.who === "members" && draft.members.length === 0 ? "Choose at least one member." : null

export const missingChannels = (draft: Draft) =>
  draft.listens === "any" && draft.channelMode !== "all" && draft.channelIds.length === 0
    ? "Choose at least one channel."
    : null

/** The name a reply gets when nobody types one: its first phrase, or who it's for. */
export function autoName(draft: Draft) {
  const source = draft.triggers[0] ?? (draft.who === "members" && draft.members[0] && `For ${draft.members[0].name}`)
  if (!source) return ""
  return (source.charAt(0).toUpperCase() + source.slice(1)).slice(0, REPLY_LIMITS.name).trim()
}

function list(names: string[]) {
  return names.length > 2 ? `${names[0]} and ${names.length - 1} others` : names.join(" and ")
}

export const whoSummary = (draft: Draft) =>
  draft.who === "members" ? list(draft.members.map((member) => member.name)) || "Chosen members" : "Anyone"

export const listensSummary = (draft: Draft) => (draft.listens === "any" ? "any message" : "@Otto messages")

export function whereSummary(draft: Draft, channelName: (id: string) => string) {
  if (draft.channelMode === "all") return "All channels"
  const channels = list(draft.channelIds.map(channelName))
  return draft.channelMode === "only" ? `Only ${channels}` : `All except ${channels}`
}

export const hasPace = (draft: Draft) => draft.who === "members" || draft.listens === "any"

export function paceSummary(draft: Draft) {
  const often = chanceLabel(draft.chance)
  if (draft.listens === "any") {
    return `${often}, then rests ${cooldownLabel(draft.cooldownMinutes)} after ${inARowLabel(draft.repliesBeforeRest)}`
  }
  return draft.cooldownMinutes ? `${often}, then waits ${cooldownLabel(draft.cooldownMinutes)}` : often
}

/** A reply without Discord's markdown marks, for the one-line preview in the list. */
export function plainText(text: string) {
  return text
    .replace(/\[([^\]]+)\]\([^)]+\)/g, "$1")
    .replace(/(\*\*|__|~~|`)(.+?)\1/g, "$2")
    .replace(/(^|\W)[*_]([^*_\s][^*_]*)[*_](?=\W|$)/g, "$1$2")
    .replace(/\s+/g, " ")
}
