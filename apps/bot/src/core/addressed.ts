/**
 * Whether a message speaks to Otto, and what it says once Otto's mention is
 * taken out. Plain text in and out, so it's easy to test; mentions.ts gathers
 * what it needs from Discord.
 */

/**
 * - mention: "@Otto …" (Otto's user or its own role) anywhere in the text.
 * - reply: a reply, with no @Otto in the text, to one of Otto's own replies
 *   (a conversation). Gets the same commands, and saved replies or AI answers,
 *   but never the "here's what I can do" help.
 * - post-reply: a reply to something Otto posted on its own, like a live alert,
 *   a scheduled summary or a reminder. Only commands said at the very start count.
 */
export type AddressKind = "mention" | "reply" | "post-reply";

export type Addressed = {
  how: AddressKind;
  /** The text with Otto's mention taken out and spaces squeezed. */
  text: string;
  /** "@Otto" starts the message, or it's only the mention. */
  startsWithMention: boolean;
};

/** Replies that only say thanks or laugh, which Otto lets be. */
const SMALL_TALK = new RegExp(
  String.raw`^(?:(?:thanks?|thank\s+you|thx|ty(?:sm|vm)?|so\s+much|a\s+lot|ok(?:ay)?|k|kk|cool|nice|neat|great|awesome|perfect|sweet|` +
    String.raw`lol|lmao|rofl|ha(?:ha)+|he(?:he)+|yes|yep|yeah|yup|no|nope|nah|got\s+it|good\s+bot|bad\s+bot|wow|oh|ah|hmm+|gg|w|l|otto)` +
    String.raw`\b[\s!.,?]*){1,4}$`,
  "i",
);

/** Letters or numbers: a reply with only emoji, stickers or pictures says nothing to answer. */
const HAS_WORDS = /[\p{L}\p{N}]/u;
/** A server's own emoji, like <:pog:123>: letters, but not words. */
const CUSTOM_EMOJI = /<a?:\w+:\d+>/g;

/** Someone other than Otto is mentioned: a reply that's talking to them. */
const OTHER_MENTION = /<@[!&]?\d+>/;

export function addressedToOtto(input: {
  content: string;
  botId: string;
  /** Otto's own role, the one Discord made when Otto joined. */
  roleId?: string;
  /** The message replies to one of Otto's messages: a reply of Otto's, or a post of its own. */
  repliedTo?: "conversation" | "post" | null;
}): Addressed | null {
  const tag = `(?:<@!?${input.botId}>${input.roleId ? `|<@&${input.roleId}>` : ""})`;
  const mention = new RegExp(tag, "g");
  if (mention.test(input.content)) {
    const text = input.content.replace(mention, " ").replace(/\s+/g, " ").trim();
    const startsWithMention = new RegExp(`^\\s*${tag}`).test(input.content) || text === "";
    return { how: "mention", text, startsWithMention };
  }

  if (!input.repliedTo) return null;
  const text = input.content.replace(/\s+/g, " ").trim();
  if (!HAS_WORDS.test(text.replace(CUSTOM_EMOJI, "")) || OTHER_MENTION.test(text) || SMALL_TALK.test(text)) return null;
  return { how: input.repliedTo === "conversation" ? "reply" : "post-reply", text, startsWithMention: false };
}

/**
 * What handles a message to Otto: the first command whose pattern matches, the
 * fallback (saved replies, AI answers, help), or nothing.
 * - mention: any match, then the fallback if "@Otto" started the message.
 * - reply: only matches at the very start ("thanks for the summary" isn't
 *   "summarize"), then the fallback.
 * - post-reply: only matches at the very start, and never the fallback.
 */
export function routeMention<C extends { pattern: RegExp }>(
  addressed: Addressed,
  commands: readonly C[],
): { command: C; match: RegExpExecArray } | "fallback" | null {
  for (const command of commands) {
    command.pattern.lastIndex = 0;
    const match = command.pattern.exec(addressed.text);
    if (match && (addressed.how === "mention" || match.index === 0)) return { command, match };
  }
  if (addressed.how === "reply" || (addressed.how === "mention" && addressed.startsWithMention)) return "fallback";
  return null;
}
