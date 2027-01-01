/**
 * Whether a message speaks to Otto, and what it says once Otto's mention is
 * taken out. Plain text in and out, so it's easy to test; mentions.ts gathers
 * what it needs from Discord.
 */

import { withoutLinks } from "@repo/backend/convex/lib/links";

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
  /** "@Otto" is further in, in a sentence that speaks to Otto ("Mayans invented it. Hey @Otto, is that true?"). */
  asksMidMessage: boolean;
};

/** Replies that only say thanks or laugh, which Otto lets be. */
const SMALL_TALK = new RegExp(
  String.raw`^(?:(?:thanks?|thank\s+you|thx|ty(?:sm|vm)?|so\s+much|a\s+lot|ok(?:ay)?|k|kk|cool|nice|neat|great|awesome|perfect|sweet|` +
    String.raw`lol|lmao|rofl|ha(?:ha)+|he(?:he)+|yes|yep|yeah|yup|no|nope|nah|got\s+it|good\s+bot|bad\s+bot|wow|oh|ah|hmm+|gg|w|l|otto)` +
    String.raw`\b[\s!.,?]*){1,4}$`,
  "i",
);

/** Letters or numbers: a reply with only emoji, stickers, pictures or links says nothing to answer. */
const HAS_WORDS = /[\p{L}\p{N}]/u;
/** A server's own emoji, like <:pog:123>: letters, but not words. */
const CUSTOM_EMOJI = /<a?:\w+:\d+>/g;

/** Someone other than Otto is mentioned: a reply that's talking to them. */
const OTHER_MENTION = /<@[!&]?\d+>/;

/** The end of a word, so "hi" isn't found in "his", or "there" in "there's". */
const WORD_END = String.raw`(?!['’]?[\p{L}\p{N}])`;
/** Spaces, punctuation and emoji between words, but not the start of a mention. */
const GAP = String.raw`[^\p{L}\p{N}<]*`;
/** One greeting, with room for stretched letters ("heyyy", "yooo") and a dropped g ("mornin"). */
const GREETING =
  String.raw`(?:he+y+a*|hi+(?:ya+)?|hel+o+|yo+|ay+o+|ok(?:ay)?|s+u+p+|wh?a[sz]+[ua]+p+|howdy+|greetings|g['’]?day|g[mn]|` +
  String.raw`(?:good\s*)?morning*|good\s*(?:evening*|afternoon|day|night)|happy\s+(?:new\s+year|holidays|\p{L}+day)|merry\s+(?:christmas|xmas)|` +
  String.raw`hola|bonjour|salut|ciao|hallo|aloha)${WORD_END}`;
/** One or more greetings in a row: "hey", "oh hi", "hey there, good morning". */
const GREETINGS = String.raw`(?:${GAP}(?:(?:oh|ah|well)${WORD_END}${GAP})?${GREETING}(?:${GAP}(?:there|again)${WORD_END})?)+${GAP}`;
/** What people call someone they greet: "hey buddy", "good morning to you, my friend". */
const FRIEND = String.raw`(?:(?:to\s+you|my|dear|old|friend|buddy|bud|pal|man|dude|bro|mate)${WORD_END}${GAP}){0,3}`;
/** A question mark with no words after it, so one inside a link doesn't count. */
const QUESTION = /\?[^\p{L}\p{N}]*$/u;

/** How a question starts, for people who skip the question mark. "What a day" isn't one. */
const QUESTION_OPENER = String.raw`(?:(?:is|are|was|were|do|does|did|can|could|would|will|should|has)(?:n['’]?t)?|(?:what|who|when|where|why|how)(?:['’]?(?:s|re|d))?|which|whose)\b(?!\s+an?\b)`;

/** The text without Discord's quoted lines: "> …", and everything after ">>> ". */
const withoutQuotes = (content: string) => content.replace(/^\s*>>> [\s\S]*/m, "").replace(/^\s*> .*$/gm, "");

/**
 * Whether a sentence with Otto's mention in it speaks to Otto: it starts with the mention
 * (or a greeting and the mention), or it's a question that isn't put to someone else. Without
 * a question mark, it has to start like a question and end with the mention ("is this true @Otto").
 * "hey buddy @Otto" only counts when that's all it says: "hey man @Otto is down" is said to a friend.
 * Talk about Otto ("lol ask @Otto") and thanks ("@Otto thanks!") don't count.
 */
function speaksToOtto(content: string, tag: string) {
  const mention = new RegExp(tag, "g");
  const asksOttoLast = new RegExp(`^(?:${GREETINGS})?${QUESTION_OPENER}.*${tag}[^\\p{L}\\p{N}]*$`, "iu");
  const opensWithOtto = new RegExp(`^(?:${GREETINGS})?${tag}`, "iu");
  const onlyGreetsOtto = new RegExp(`^${GREETINGS}${FRIEND}${tag}[^\\p{L}\\p{N}]*$`, "iu");
  const said = withoutQuotes(content).replace(CUSTOM_EMOJI, " ").trim();
  if (onlyGreetsOtto.test(said) && !SMALL_TALK.test(said.replace(mention, " ").trim())) return true;
  return said
    .split(/(?<=[.!?…])\s+|\n+/)
    .map((sentence) => sentence.trim())
    .some((sentence) => {
      const words = sentence.replace(mention, " ").trim();
      if (words === sentence || SMALL_TALK.test(words)) return false;
      if (opensWithOtto.test(sentence) || onlyGreetsOtto.test(sentence)) return true;
      return (QUESTION.test(sentence) || asksOttoLast.test(sentence)) && !/^<@[!&]?\d+>/.test(sentence);
    });
}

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
    return {
      how: "mention",
      text,
      startsWithMention,
      asksMidMessage: !startsWithMention && speaksToOtto(input.content, tag),
    };
  }

  if (!input.repliedTo) return null;
  const text = input.content.replace(/\s+/g, " ").trim();
  const typed = withoutLinks(text).trim();
  if (!HAS_WORDS.test(typed.replace(CUSTOM_EMOJI, "")) || OTHER_MENTION.test(text) || SMALL_TALK.test(typed)) return null;
  return { how: input.repliedTo === "conversation" ? "reply" : "post-reply", text, startsWithMention: false, asksMidMessage: false };
}

/**
 * What a message to Otto gets, tried in this order:
 * 1. The first command whose pattern matches. A command always wins.
 *    - mention: a match anywhere.
 *    - reply, post-reply: only a match at the very start ("thanks for the
 *      summary" isn't "summarize").
 * 2. A member reply, when `memberReply` is true: "@Otto" messages only, even
 *    when the mention is mid-message ("lol ask @Otto").
 * 3. The fallback (saved replies, AI answers, help), when `fallback` is true:
 *    "@Otto" started the message, a sentence further in speaks to Otto, or it's
 *    a reply to one of Otto's replies.
 *    Never for replies to Otto's own posts.
 */
export type MentionRoute<C> =
  | { command: C; match: RegExpExecArray }
  | { command?: undefined; memberReply: boolean; fallback: boolean };

/** Where a message to Otto goes (see MentionRoute), or null when nothing should answer it. */
export function routeMention<C extends { pattern: RegExp }>(
  addressed: Addressed,
  commands: readonly C[],
): MentionRoute<C> | null {
  for (const command of commands) {
    command.pattern.lastIndex = 0;
    const match = command.pattern.exec(addressed.text);
    if (match && (addressed.how === "mention" || match.index === 0)) return { command, match };
  }
  const memberReply = addressed.how === "mention";
  const fallback = addressed.how === "reply" || addressed.startsWithMention || addressed.asksMidMessage;
  return memberReply || fallback ? { memberReply, fallback } : null;
}
