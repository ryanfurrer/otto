/**
 * Phrase trackers: count messages that contain a phrase, like "ayo wtf",
 * match a tracker's pattern, or both.
 * Matching happens here, so message text never leaves the bot; Convex only
 * hears about messages that match (or used to, after an edit or delete).
 */
import { matchesTracker } from "@repo/backend/convex/lib/pattern";
import {
  Events,
  MessageType,
  type Message,
  type OmitPartialGroupDMChannel,
  type PartialMessage,
} from "discord.js";
import { api, convex, secret } from "../../core/convex";
import { on } from "../../core/types";
import { phraseTrackers } from "./live";
import { channelPath } from "./shared";

type AnyMessage = OmitPartialGroupDMChannel<Message | PartialMessage>;

/** Members' own messages: no bots, webhooks or system messages. */
function countable(message: Message) {
  return (
    !message.author.bot &&
    !message.webhookId &&
    (message.type === MessageType.Default || message.type === MessageType.Reply)
  );
}

function matching(guildId: string, content: string) {
  // One count per message, even if it says several phrases and matches the pattern too.
  return phraseTrackers(guildId).filter((t) => matchesTracker(content, t));
}

async function sync(message: Message<true>, trackerIds: ReturnType<typeof matching>) {
  const member = message.member;
  const result = await convex().mutation(api.trackers.setPhraseMatches, {
    secret: secret(),
    guildId: message.guildId,
    messageId: message.id,
    channelId: message.channelId,
    channelPath: channelPath(message.channel),
    at: message.createdTimestamp,
    trackerIds: trackerIds.map((t) => t.id),
    author: {
      userId: message.author.id,
      username: message.author.username,
      displayName: member?.displayName ?? message.author.displayName,
      avatarUrl: (member ?? message.author).displayAvatarURL({ size: 128 }),
    },
  });
  if (result.counted.length > 0) console.log(`${message.author.username} said it: ${result.counted.join(", ")}`);
}

/** The message is gone (or the bot can't see it): uncount it. */
async function forget(guildId: string, message: AnyMessage) {
  await convex().mutation(api.trackers.setPhraseMatches, {
    secret: secret(),
    guildId,
    messageId: message.id,
    channelId: message.channelId,
    at: message.createdTimestamp,
    trackerIds: [],
  });
}

const created = on(Events.MessageCreate, async (message) => {
  if (!message.inGuild() || !countable(message)) return;
  const matched = matching(message.guildId, message.content);
  // Most messages match nothing and cost nothing.
  if (matched.length > 0) await sync(message, matched);
});

const updated = on(Events.MessageUpdate, async (before, rawAfter) => {
  if (!rawAfter.guildId || phraseTrackers(rawAfter.guildId).length === 0) return;
  // Embeds loading also fire updates; only text changes matter.
  if (!before.partial && before.content === rawAfter.content) return;
  const after = rawAfter.partial ? await rawAfter.fetch() : rawAfter;
  if (!after.inGuild() || !countable(after)) return;
  const matched = matching(after.guildId, after.content);
  const matchedBefore = before.partial ? true : matching(after.guildId, before.content ?? "").length > 0;
  if (matched.length > 0 || matchedBefore) await sync(after, matched);
});

/** Only deletes that might have been counted: matched when cached, or unknown. */
function mightCount(guildId: string, message: AnyMessage) {
  if (message.partial) return true;
  return !message.author.bot && matching(guildId, message.content).length > 0;
}

const deleted = on(Events.MessageDelete, async (message) => {
  if (!message.guildId || phraseTrackers(message.guildId).length === 0) return;
  if (mightCount(message.guildId, message)) await forget(message.guildId, message);
});

const bulkDeleted = on(Events.MessageBulkDelete, async (messages, channel) => {
  const guildId = channel.guildId;
  if (phraseTrackers(guildId).length === 0) return;
  for (const message of messages.values()) {
    if (mightCount(guildId, message)) await forget(guildId, message);
  }
});

export const phraseEvents = [created, updated, deleted, bulkDeleted];
