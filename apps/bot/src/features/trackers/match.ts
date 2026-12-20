/**
 * What a message's text counts for: phrase trackers (a phrase or the
 * pattern) and the emoji use trackers' emoji it uses. No Discord imports, so
 * it's easy to test.
 */
import { trackerEmojisIn } from "@repo/backend/convex/lib/emojiText";
import { matchesTracker, type TrackerMatch } from "@repo/backend/convex/lib/pattern";

export function matchMessage<Id>(
  content: string,
  phraseTrackers: (TrackerMatch & { id: Id })[],
  emojiKeys: string[],
): { trackerIds: Id[]; emojis: string[] } {
  // One count per message, even if it says several phrases and matches the pattern too.
  const phrases = phraseTrackers.filter((t) => matchesTracker(content, t));
  return { trackerIds: phrases.map((t) => t.id), emojis: trackerEmojisIn(content, emojiKeys) };
}
