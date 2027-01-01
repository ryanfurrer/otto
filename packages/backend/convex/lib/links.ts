/**
 * Links in chat messages. A link's address isn't something anyone said: a GIF's
 * is often its title ("/angry-goose-gif-12"), so it never sets off a reply and
 * Claude never reads it. No imports: safe to use from the bot and the dashboard.
 */

const ADDRESS = String.raw`https?:\/\/[^\s<>]+`;
/** "[our rules](https://…)", which Discord shows as "our rules". */
const NAMED_LINK = new RegExp(String.raw`\[([^\]\n]*)\]\(<?https?:\/\/[^\s<>)]+>?(?:\s+"[^"\n]*")?\)`, "gi");
const LINK = new RegExp(`<?(${ADDRESS})>?`, "gi");

const GIF_SITES = /^(?:[\w-]+\.)*(?:tenor\.com|giphy\.com|gph\.is|klipy\.com)$/;

function isGif(address: string) {
  try {
    const { hostname, pathname } = new URL(address);
    return GIF_SITES.test(hostname) || pathname.toLowerCase().endsWith(".gif");
  } catch {
    return false;
  }
}

/** Whether a message links to a GIF Discord will show. It shows nothing for a link in angle brackets. */
export const showsGif = (text: string) => [...text.matchAll(LINK)].some(([link, address]) => !link.startsWith("<") && isGif(address));

/** Whether a whole phrase is a web address, like "https://discord.gg" or "discord.gg/abc". */
export const isAddress = (phrase: string) => /^(?:https?:\/\/\S+|(?:[\w-]+\.)+[a-z]{2,}(?:\/\S*)?)$/i.test(phrase.trim());

/** Only what someone typed: links are taken out, and a link's own text stays. */
export const withoutLinks = (text: string) => text.replace(NAMED_LINK, "$1").replace(LINK, " ");

/** A message as Claude reads it: each link becomes a note of what was posted. */
export const linksAsNotes = (text: string) =>
  text
    .replace(NAMED_LINK, "$1 [posted a link]")
    .replace(LINK, (_, address: string) => (isGif(address) ? "[posted a GIF]" : "[posted a link]"));
