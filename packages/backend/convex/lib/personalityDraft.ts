/**
 * What a personality draft may take from a server's chat: how people talk, never
 * who they are. Names and personal details are removed before Claude sees the
 * chat, and a draft that names or quotes someone is refused.
 */
import type { ApiMessage } from "../summaries";
import { sliceUnits } from "./replies";

export const DRAFT_CHAT = {
  channels: 3,
  /** Across all the channels. */
  messages: 500,
  minMessages: 40,
  minPeople: 3,
  /** Keeps one person from setting the tone alone. */
  messagesPerPerson: 50,
  charsPerMessage: 300,
} as const;

const DEFAULT_MESSAGE = 0;
const REPLY = 19;
const SHORTEST_NAME = 3;
const QUOTE_WORDS = 5;
const MARKED_QUOTE_WORDS = 3;

export type LearnableChat = { lines: string[]; names: string[]; people: number };

const words = (text: string) => text.toLowerCase().match(/[\p{L}\p{N}_]+/gu) ?? [];
const phrase = (text: string) => ` ${words(text).join(" ")} `;

function withoutDetails(content: string) {
  return content
    .replace(/https?:\/\/\S+/gi, "[link]")
    .replace(/<@!?\d+>/g, "@someone")
    .replace(/<@&\d+>/g, "@role")
    .replace(/<#\d+>/g, "#channel")
    .replace(/<a?:(\w+):\d+>/g, ":$1:")
    .replace(/<t:\d+(?::\w)?>/g, "[time]")
    .replace(/[\w.+-]+@[\w-]+\.[\w.-]+/g, "[email]")
    .replace(/\+?\d[\d\s().-]{6,}\d/g, "[number]")
    .replace(/\s+/g, " ")
    .trim();
}

function nameRemover(names: string[]) {
  if (names.length === 0) return (text: string) => text;
  const longestFirst = [...names].sort((a, b) => b.length - a.length);
  const any = longestFirst.map((name) => name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")).join("|");
  const pattern = new RegExp(`(?<![\\p{L}\\p{N}_])(?:${any})(?![\\p{L}\\p{N}_])`, "giu");
  return (text: string) => text.replace(pattern, "someone");
}

const saidToBot = (message: ApiMessage) =>
  /\botto\b/i.test(message.content) || !!message.mentions?.some((user) => user.bot);

/** Members' messages to each other, oldest first, ready to send. */
export function learnableChat(messages: ApiMessage[]): LearnableChat {
  const perPerson = new Map<string, number>();
  const kept: string[] = [];
  const newestFirst = [...messages].sort((a, b) => Date.parse(b.timestamp) - Date.parse(a.timestamp));
  for (const message of newestFirst) {
    if (message.type !== DEFAULT_MESSAGE && message.type !== REPLY) continue;
    if (message.author.bot || message.webhook_id || saidToBot(message)) continue;
    const text = withoutDetails(message.content);
    const count = perPerson.get(message.author.id) ?? 0;
    if (!text || count >= DRAFT_CHAT.messagesPerPerson) continue;
    perPerson.set(message.author.id, count + 1);
    kept.push(text);
  }
  const people = messages.flatMap((message) => [message.author, ...(message.mentions ?? [])]);
  const names = [...new Set(people.flatMap((user) => [user.username, user.global_name ?? ""]))].filter(
    (name) => words(name).join("").length >= SHORTEST_NAME,
  );
  const removeNames = nameRemover(names);
  return {
    lines: kept.reverse().map((text) => sliceUnits(removeNames(text), DRAFT_CHAT.charsPerMessage)),
    names,
    people: perPerson.size,
  };
}

/** The names and quotes in a draft. Empty when it's safe to show. */
export function namesAndQuotes(draft: string, { lines, names }: Pick<LearnableChat, "lines" | "names">) {
  const said = lines.map(phrase);
  const drafted = words(draft);
  const runs = drafted
    .slice(0, Math.max(0, drafted.length - QUOTE_WORDS + 1))
    .map((_, start) => drafted.slice(start, start + QUOTE_WORDS).join(" "));
  const marked = [...draft.matchAll(/["“”«»]([^"“”«»]+)["“”«»]/g)]
    .map(([, text]) => text)
    .filter((text) => words(text).length >= MARKED_QUOTE_WORDS);
  return [
    ...names.filter((name) => phrase(draft).includes(phrase(name))),
    ...[...runs, ...marked].filter((text) => said.some((line) => line.includes(phrase(text)))),
  ];
}
