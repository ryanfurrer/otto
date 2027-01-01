/**
 * Saved replies: matching an "@Otto …" question to a reply a server wrote.
 * No AI and no database here, so the dashboard's "Try a question" box runs
 * the same code in the browser.
 */

import { countsInChannel, type ChannelFilter } from "./channels";
import { isAddress, withoutLinks } from "./links";

export const REPLY_LIMITS = {
  name: 60,
  trigger: 100,
  /** Phrases per reply. Matching is a plain substring check per phrase, so this only limits how long the editor gets. */
  triggers: 25,
  /**
   * Discord's message limit. It counts UTF-16 code units, the same as
   * `String.length`: an emoji like 🙂 is 2, and a flag or 🧑‍💻 more. The
   * dashboard and the server both check `.length`, so they agree with Discord.
   */
  reply: 2000,
  /** Reply variations per saved reply, counting the first. Otto picks one each time. */
  variants: 10,
} as const;

/** The first `max` UTF-16 code units of `text`, without cutting an emoji or other pair in half. */
export function sliceUnits(text: string, max: number) {
  if (text.length <= max) return text;
  const last = text.charCodeAt(max - 1);
  // A high surrogate at the end would be half a character: drop it.
  return text.slice(0, last >= 0xd800 && last <= 0xdbff ? max - 1 : max);
}

/** Phrases from pasted text: split on commas and new lines, tidied, empty ones dropped. */
export function splitPhrases(text: string) {
  return text
    .split(/[,\r\n]+/)
    .map((piece) => piece.replace(/\s+/g, " ").trim())
    .filter(Boolean);
}

/** Lowercase, accents and punctuation gone, single spaces. "How do I get ARTIST?!" → "how do i get artist". */
export function normalizeForMatch(text: string) {
  return text
    .toLowerCase()
    .normalize("NFKD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/<[@#][!&]?\d+>/g, " ")
    .replace(/[^\p{L}\p{N}\s]/gu, " ")
    .replace(/\s+/g, " ")
    .trim();
}

type Matchable = ChannelFilter & { triggers: string[]; enabled: boolean; members?: { userId: string }[] };

/** The length of the longest of `triggers` in `text` as whole words, and which it is. Null when none is there. A link's address only counts for a phrase that is one. */
function longestPhrase(text: string, triggers: string[]): { trigger: string; length: number } | null {
  const typed = ` ${normalizeForMatch(withoutLinks(text))} `;
  const everything = ` ${normalizeForMatch(text)} `;
  let best: { trigger: string; length: number } | null = null;
  for (const trigger of triggers) {
    const needle = normalizeForMatch(trigger);
    if (!needle || !(isAddress(trigger) ? everything : typed).includes(` ${needle} `)) continue;
    if (!best || needle.length > best.length) best = { trigger, length: needle.length };
  }
  return best;
}

/**
 * The enabled reply with a trigger phrase in `text`, as whole words. When
 * several match, the longest phrase wins: it's the most specific. Member
 * replies are skipped: only their members set them off (`memberReplyCandidates`).
 * With `path` (see `countsInChannel`), so are replies that don't listen in that channel.
 */
export function matchReply<T extends Matchable>(
  text: string,
  replies: T[],
  path?: string[],
): { reply: T; trigger: string } | null {
  let best: { reply: T; trigger: string; length: number } | null = null;
  for (const reply of replies) {
    if (!reply.enabled || (reply.members && reply.members.length > 0)) continue;
    if (path && !countsInChannel(reply, path)) continue;
    const found = longestPhrase(text, reply.triggers);
    if (found && (!best || found.length > best.length)) best = { reply, ...found };
  }
  return best && { reply: best.reply, trigger: best.trigger };
}

// ------------------------------------------------------------ variations

/**
 * A saved reply can have several ways to say it. `reply` is always the first;
 * `alternatives` (optional, so older rows work as they are) are the others.
 */
export function replyVariants(reply: { reply: string; alternatives?: string[] }) {
  return [reply.reply, ...(reply.alternatives ?? [])];
}

/**
 * The index of the variation to send: random, never `last` again when there is
 * more than one. `random` is injectable for tests (and defaults to Math.random).
 * Picks among the other n - 1 and skips over `last`, so each is equally likely.
 */
export function pickVariant(count: number, last: number | undefined, random: () => number = Math.random) {
  if (count <= 1) return 0;
  if (last === undefined || !Number.isInteger(last) || last < 0 || last >= count) return Math.floor(random() * count);
  const n = Math.floor(random() * (count - 1));
  return n >= last ? n + 1 : n;
}

/**
 * Extra variations as saved: trimmed, empty and repeated ones (or ones that
 * repeat the first reply) dropped. Returns a reason when there are too many or
 * one is too long, since cutting a reply short without saying so would lose
 * someone's words.
 */
export function cleanAlternatives(first: string, alternatives: string[]): { ok: true; value: string[] } | { ok: false; message: string } {
  const seen = new Set([first.trim()]);
  const out: string[] = [];
  for (const raw of alternatives) {
    const text = raw.trim();
    if (!text || seen.has(text)) continue;
    if (text.length > REPLY_LIMITS.reply) {
      return {
        ok: false,
        message: `Discord messages can be ${REPLY_LIMITS.reply} characters at most. Reply ${out.length + 2} is ${text.length}.`,
      };
    }
    seen.add(text);
    out.push(text);
  }
  if (out.length + 1 > REPLY_LIMITS.variants) {
    return { ok: false, message: `A reply can have ${REPLY_LIMITS.variants} variations at most.` };
  }
  return { ok: true, value: out };
}

/** Trimmed, deduped (by how they match) and capped trigger phrases. */
export function cleanTriggers(triggers: string[]) {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const raw of triggers) {
    const trigger = sliceUnits(raw.replace(/\s+/g, " ").trim(), REPLY_LIMITS.trigger);
    const key = normalizeForMatch(trigger);
    if (!key || seen.has(key)) continue;
    seen.add(key);
    out.push(trigger);
  }
  return out.slice(0, REPLY_LIMITS.triggers);
}

// ------------------------------------------------------------ member replies

/**
 * A member reply is a saved reply with `members`: only those people set it
 * off, by @mentioning Otto. With no phrases it answers anything they say to
 * Otto; with phrases, only messages that include one. `chance` and
 * `cooldownMinutes` keep a joke reply from firing every time.
 */
export const MEMBER_REPLY = {
  /** Most members one reply listens to. */
  members: 10,
  /** "Reply 1 in N times". 1 = every time. */
  chances: [1, 2, 3, 5, 10],
  /** Minutes before it can fire again, server-wide. 0 = no wait. */
  cooldowns: [0, 1, 10, 60, 1440],
  /** For a new member reply: 1 in 3 times, then a 10 minute rest. */
  defaultChance: 3,
  defaultCooldownMinutes: 10,
  maxChance: 100,
  maxCooldownMinutes: 7 * 24 * 60,
} as const;

export type ReplyMember = { userId: string; name: string };

type MemberMatchable = Matchable & { members?: ReplyMember[] };

/**
 * A member's name as saved on a reply: single spaces, trimmed, capped. The bot
 * runs it too, to tell whether a saved name is out of date without asking.
 */
export function cleanMemberName(name: string) {
  return name.replace(/\s+/g, " ").trim().slice(0, 100);
}

/** Whether a reply is for chosen members only. */
export function isMemberReply(reply: { members?: ReplyMember[] }) {
  return !!reply.members && reply.members.length > 0;
}

/**
 * The member replies `userId` could set off with `text`, best first: ones
 * whose phrase matched (longest phrase first), then ones with no phrases.
 * Chance and cooldown are checked by whoever sends it.
 */
export function memberReplyCandidates<T extends MemberMatchable>(text: string, userId: string, replies: T[]): T[] {
  const mine = replies.filter((r) => r.enabled && r.members?.some((m) => m.userId === userId));
  const phrased: { reply: T; length: number }[] = [];
  const anything: T[] = [];
  for (const reply of mine) {
    if (reply.triggers.length === 0) {
      anything.push(reply);
      continue;
    }
    const found = longestPhrase(text, reply.triggers);
    if (found) phrased.push({ reply, length: found.length });
  }
  phrased.sort((a, b) => b.length - a.length);
  return [...phrased.map((p) => p.reply), ...anything];
}

// ------------------------------------------------------------ any-message replies

/**
 * A saved reply with `anyMessage` listens to every message, not only ones to
 * Otto. People pile on when Otto first joins in, so it sends a few in a row
 * before it rests. It always rests, so it can't take over a chat.
 */
export const CHAT_REPLY = {
  /** Replies it sends before a rest. */
  inARow: [1, 2, 3, 5, 10],
  maxInARow: 20,
  /** Minutes it rests. */
  cooldowns: MEMBER_REPLY.cooldowns.filter((minutes) => minutes > 0),
  minCooldownMinutes: 1,
  defaultChance: 1,
  defaultInARow: 5,
  defaultCooldownMinutes: 10,
} as const;

/** The any-message replies this message could set off, longest phrase first. Chance and rest are checked by whoever sends it. */
export function chatReplyCandidates<T extends MemberMatchable & { anyMessage?: boolean }>(
  message: { text: string; userId: string; channelPath: string[] },
  replies: T[],
): T[] {
  return replies
    .flatMap((reply) => {
      if (!reply.enabled || !reply.anyMessage) return [];
      if (isMemberReply(reply) && !reply.members?.some((m) => m.userId === message.userId)) return [];
      if (!countsInChannel(reply, message.channelPath)) return [];
      const found = longestPhrase(message.text, reply.triggers);
      return found ? [{ reply, length: found.length }] : [];
    })
    .sort((a, b) => b.length - a.length)
    .map((c) => c.reply);
}

/** "1 reply", "3 replies". */
export function inARowLabel(count: number) {
  return count === 1 ? "1 reply" : `${count} replies`;
}

/** "1 in 3 times", "every time". */
export function chanceLabel(chance: number | undefined) {
  return !chance || chance <= 1 ? "Every time" : chance === 2 ? "Half the time" : `1 in ${chance} times`;
}

/** "No wait", "10 minutes", "1 hour", "1 day". */
export function cooldownLabel(minutes: number | undefined) {
  if (!minutes) return "No wait";
  if (minutes % 1440 === 0) return minutes === 1440 ? "1 day" : `${minutes / 1440} days`;
  if (minutes % 60 === 0) return minutes === 60 ? "1 hour" : `${minutes / 60} hours`;
  return minutes === 1 ? "1 minute" : `${minutes} minutes`;
}
