/**
 * Trackers that read message text: phrase trackers count messages that
 * contain a phrase ("ayo wtf"), and emoji use trackers count messages that use
 * an emoji (💀). Matching happens here, so message text never leaves the bot;
 * Convex only hears about messages that match (or used to, after an edit or
 * delete).
 */
import { trackerEmojisIn } from "@repo/backend/convex/lib/emojiText";
import { matchesPhrase } from "@repo/backend/convex/lib/phrase";
import {
  Events,
  MessageType,
  type Message,
  type OmitPartialGroupDMChannel,
  type PartialMessage,
} from "discord.js";
import { api, convex, secret } from "../../core/convex";
import { on } from "../../core/types";
import { phraseTrackers, readsMessages, usedEmojiKeys } from "./live";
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

/** What the text matches: phrase trackers, and the emoji use trackers' emoji it uses. */
function matching(guildId: string, content: string) {
  const phrases = phraseTrackers(guildId).filter((t) =>
    t.phrases.some((phrase) => matchesPhrase(content, phrase, t.matchCase)),
  );
  return { trackerIds: phrases.map((t) => t.id), emojis: trackerEmojisIn(content, usedEmojiKeys(guildId)) };
}

type Match = ReturnType<typeof matching>;

const any = (match: Match) => match.trackerIds.length > 0 || match.emojis.length > 0;

async function sync(message: Message<true>, match: Match) {
  const member = message.member;
  const result = await convex().mutation(api.trackers.setPhraseMatches, {
    secret: secret(),
    guildId: message.guildId,
    messageId: message.id,
    channelId: message.channelId,
    channelPath: channelPath(message.channel),
    at: message.createdTimestamp,
    trackerIds: match.trackerIds,
    emojis: match.emojis,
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
    emojis: [],
  });
}

const created = on(Events.MessageCreate, async (message) => {
  if (!message.inGuild() || !countable(message)) return;
  const match = matching(message.guildId, message.content);
  // Most messages match nothing and cost nothing.
  if (any(match)) await sync(message, match);
});

const updated = on(Events.MessageUpdate, async (before, rawAfter) => {
  if (!rawAfter.guildId || !readsMessages(rawAfter.guildId)) return;
  // Embeds loading also fire updates; only text changes matter.
  if (!before.partial && before.content === rawAfter.content) return;
  const after = rawAfter.partial ? await rawAfter.fetch() : rawAfter;
  if (!after.inGuild() || !countable(after)) return;
  const match = matching(after.guildId, after.content);
  const matchedBefore = before.partial ? true : any(matching(after.guildId, before.content ?? ""));
  if (any(match) || matchedBefore) await sync(after, match);
});

/** Only deletes that might have been counted: matched when cached, or unknown. */
function mightCount(guildId: string, message: AnyMessage) {
  if (message.partial) return true;
  return !message.author.bot && any(matching(guildId, message.content));
}

const deleted = on(Events.MessageDelete, async (message) => {
  if (!message.guildId || !readsMessages(message.guildId)) return;
  if (mightCount(message.guildId, message)) await forget(message.guildId, message);
});

const bulkDeleted = on(Events.MessageBulkDelete, async (messages, channel) => {
  const guildId = channel.guildId;
  if (!readsMessages(guildId)) return;
  for (const message of messages.values()) {
    if (mightCount(guildId, message)) await forget(guildId, message);
  }
});

export const phraseEvents = [created, updated, deleted, bulkDeleted];
