/**
 * Saved replies: matching an "@Otto …" question to a reply a server wrote.
 * No AI and no database here, so the dashboard's "Try a question" box runs
 * the same code in the browser.
 */

export const REPLY_LIMITS = {
  name: 60,
  trigger: 100,
  triggers: 10,
  /** Discord's message limit, less room for nothing else. */
  reply: 2000,
} as const;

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

type Matchable = { triggers: string[]; enabled: boolean };

/**
 * The enabled reply with a trigger phrase in `text`, as whole words. When
 * several match, the longest phrase wins: it's the most specific.
 */
export function matchReply<T extends Matchable>(text: string, replies: T[]): { reply: T; trigger: string } | null {
  const haystack = ` ${normalizeForMatch(text)} `;
  let best: { reply: T; trigger: string; length: number } | null = null;
  for (const reply of replies) {
    if (!reply.enabled) continue;
    for (const trigger of reply.triggers) {
      const needle = normalizeForMatch(trigger);
      if (!needle || !haystack.includes(` ${needle} `)) continue;
      if (!best || needle.length > best.length) best = { reply, trigger, length: needle.length };
    }
  }
  return best && { reply: best.reply, trigger: best.trigger };
}

/** Trimmed, deduped (by how they match) and capped trigger phrases. */
export function cleanTriggers(triggers: string[]) {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const raw of triggers) {
    const trigger = raw.replace(/\s+/g, " ").trim().slice(0, REPLY_LIMITS.trigger);
    const key = normalizeForMatch(trigger);
    if (!key || seen.has(key)) continue;
    seen.add(key);
    out.push(trigger);
  }
  return out.slice(0, REPLY_LIMITS.triggers);
}
