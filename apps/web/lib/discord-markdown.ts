/**
 * A small parser for the markdown Discord messages use, so the saved board can
 * show a message the way Discord does. It returns a tree; `DiscordMarkdown`
 * (components/app/discord-markdown.tsx) draws it. Nothing here makes HTML, so
 * message text can't inject any.
 *
 * Covers what people actually send: **bold**, *italic*, __underline__,
 * ~~strike~~, ||spoilers||, `code`, code blocks, > quotes, # headings, -# small
 * text, lists, links, mentions, custom emoji and <t:…> timestamps. Like
 * Discord, anything it doesn't understand shows as typed.
 */

export type Inline =
  | { type: "text"; text: string }
  | { type: "emoji"; text: string }
  | { type: "strong" | "em" | "underline" | "strike" | "spoiler"; children: Inline[] }
  | { type: "code"; text: string }
  | { type: "link"; url: string; children: Inline[] }
  | { type: "user"; id: string }
  | { type: "channel"; id: string }
  | { type: "role"; id: string }
  | { type: "everyone"; text: "@everyone" | "@here" }
  | { type: "command"; name: string }
  | { type: "customEmoji"; id: string; name: string; animated: boolean }
  | { type: "timestamp"; at: number; style: TimestampStyle }

export type Block =
  | { type: "paragraph"; children: Inline[] }
  | { type: "heading"; level: 1 | 2 | 3; children: Inline[] }
  | { type: "subtext"; children: Inline[] }
  | { type: "list"; ordered: boolean; start: number; items: Inline[][] }
  | { type: "quote"; children: Block[] }
  | { type: "codeBlock"; language?: string; text: string }

export type TimestampStyle = "t" | "T" | "d" | "D" | "f" | "F" | "R"

type Rule = { pattern: RegExp; parse: (match: RegExpExecArray, previous: string) => Inline | null }

/** Wraps a rule's inner text, parsed again for nested formatting. */
const wrap =
  (type: "strong" | "em" | "underline" | "strike" | "spoiler") =>
  (match: RegExpExecArray): Inline => ({ type, children: parseInline(match[1]!) })

const URL_END = /[.,:;"')\]!?]+$/

/** Tried in order at each position; the first match wins. */
const RULES: Rule[] = [
  { pattern: /\\([^0-9A-Za-z\s])/y, parse: (m) => ({ type: "text", text: m[1]! }) },
  { pattern: /(`+)([\s\S]*?[^`])\1(?!`)/y, parse: (m) => ({ type: "code", text: m[2]!.trim() || m[2]! }) },
  {
    pattern: /<(a?):(\w{2,32}):(\d+)>/y,
    parse: (m) => ({ type: "customEmoji", animated: m[1] === "a", name: m[2]!, id: m[3]! }),
  },
  { pattern: /<@!?(\d+)>/y, parse: (m) => ({ type: "user", id: m[1]! }) },
  { pattern: /<@&(\d+)>/y, parse: (m) => ({ type: "role", id: m[1]! }) },
  { pattern: /<#(\d+)>/y, parse: (m) => ({ type: "channel", id: m[1]! }) },
  { pattern: /<\/([\w-]+(?: [\w-]+){0,2}):\d+>/y, parse: (m) => ({ type: "command", name: m[1]! }) },
  {
    pattern: /<t:(-?\d{1,13})(?::([tTdDfFR]))?>/y,
    parse: (m) => ({ type: "timestamp", at: Number(m[1]) * 1000, style: (m[2] as TimestampStyle) ?? "f" }),
  },
  { pattern: /@(everyone|here)\b/y, parse: (m) => ({ type: "everyone", text: `@${m[1]}` as "@everyone" | "@here" }) },
  {
    pattern: /\[((?:\\.|[^\]\n\\])+)\]\(\s*<?(https?:\/\/[^\s)<>]+)>?(?:\s+"[^"\n]*")?\s*\)/y,
    parse: (m) => ({ type: "link", url: m[2]!, children: parseInline(m[1]!) }),
  },
  {
    pattern: /<(https?:\/\/[^\s>]+)>/y,
    parse: (m) => ({ type: "link", url: m[1]!, children: [{ type: "text", text: m[1]! }] }),
  },
  {
    pattern: /https?:\/\/[^\s<]+/y,
    parse: (m) => {
      // Trailing punctuation belongs to the sentence, not the link (Discord keeps a closing paren if it opened one).
      let url = m[0]
      const trail = URL_END.exec(url)?.[0] ?? ""
      url = url.slice(0, url.length - trail.length)
      if (trail.startsWith(")") && url.includes("(")) url += ")"
      m[0] = url // So the parser moves past the link only.
      return { type: "link", url, children: [{ type: "text", text: url }] }
    },
  },
  { pattern: /\|\|([\s\S]+?)\|\|/y, parse: wrap("spoiler") },
  { pattern: /\*\*([\s\S]+?)\*\*(?!\*)/y, parse: wrap("strong") },
  { pattern: /__([\s\S]+?)__(?!_)/y, parse: wrap("underline") },
  { pattern: /~~([\s\S]+?)~~/y, parse: wrap("strike") },
  { pattern: /\*(?=\S)((?:\*\*[\s\S]*?\*\*|[^*])+?)(?<=\S)\*(?!\*)/y, parse: wrap("em") },
  {
    // Underscores only count at word edges, so snake_case_names stay as typed.
    pattern: /_((?:__|\\[\s\S]|[^\\_])+?)_(?![A-Za-z0-9_])/y,
    parse: (m, previous) => (/[A-Za-z0-9]$/.test(previous) ? null : wrap("em")(m)),
  },
]

/** Plain text up to the next character a rule could start at. */
const PLAIN = /[^\\`<@\[h|*_~]+/y

/** One emoji: a flag, a keycap, or a pictograph with its modifiers and joins. */
const EMOJI =
  /\p{Regional_Indicator}{2}|[0-9#*]️?⃣|\p{Extended_Pictographic}(?:️|\p{Emoji_Modifier})?(?:‍\p{Extended_Pictographic}(?:️|\p{Emoji_Modifier})?)*/gu

/**
 * Whether a match is an emoji Discord would draw as one. Symbols like © and ↔
 * are pictographs too, but stay text unless they're followed by U+FE0F.
 */
function looksLikeEmoji(match: string) {
  const first = match.codePointAt(0)!
  return (
    match.length > 2 ||
    match.includes("️") ||
    match.includes("⃣") ||
    first >= 0x1f000 ||
    (first >= 0x2600 && first <= 0x27bf) ||
    (first >= 0x2b00 && first <= 0x2bff) ||
    (first >= 0x231a && first <= 0x23ff)
  )
}

/** Splits plain text into text and emoji runs. */
function splitEmoji(text: string): Inline[] {
  const out: Inline[] = []
  let last = 0
  for (const match of text.matchAll(EMOJI)) {
    if (!looksLikeEmoji(match[0])) continue
    if (match.index > last) out.push({ type: "text", text: text.slice(last, match.index) })
    out.push({ type: "emoji", text: match[0] })
    last = match.index + match[0].length
  }
  if (last < text.length) out.push({ type: "text", text: text.slice(last) })
  return out
}

/** Parses one run of text (no block syntax) into inline nodes. */
export function parseInline(text: string): Inline[] {
  const out: Inline[] = []
  let plain = ""
  const flush = () => {
    if (plain) out.push(...splitEmoji(plain))
    plain = ""
  }
  let i = 0
  while (i < text.length) {
    let matched = false
    for (const rule of RULES) {
      rule.pattern.lastIndex = i
      const m = rule.pattern.exec(text)
      if (!m) continue
      const node = rule.parse(m, text.slice(Math.max(0, i - 1), i))
      if (!node) continue
      flush()
      out.push(node)
      i += m[0].length
      matched = true
      break
    }
    if (matched) continue
    PLAIN.lastIndex = i + 1
    const run = PLAIN.exec(text)
    const end = run ? i + 1 + run[0].length : i + 1
    plain += text.slice(i, end)
    i = end
  }
  flush()
  return out
}

const FENCE = /```(?:([\w+#.-]{1,20})\n)?\n?([\s\S]*?)\n?```/g

/** Parses a whole message into blocks. */
export function parseMessage(text: string): Block[] {
  const blocks: Block[] = []
  let last = 0
  for (const match of text.matchAll(FENCE)) {
    blocks.push(...parseLines(text.slice(last, match.index)))
    if (match[2]!.trim() || match[1]) blocks.push({ type: "codeBlock", language: match[1], text: match[2]! })
    last = match.index + match[0].length
  }
  blocks.push(...parseLines(text.slice(last)))
  return blocks
}

const HEADING = /^(#{1,3}) +(\S.*)$/
const SUBTEXT = /^-# +(\S.*)$/
const BULLET = /^ *[-*] +(\S.*)$/
const NUMBERED = /^ *(\d{1,9})\. +(\S.*)$/

/** Block syntax that works line by line: quotes, headings, small text and lists. */
function parseLines(text: string, inQuote = false): Block[] {
  const lines = text.replace(/^\n+|\n+$/g, "").split("\n")
  if (lines.length === 1 && lines[0] === "") return []
  const blocks: Block[] = []
  let paragraph: string[] = []
  const flushParagraph = () => {
    // Discord keeps blank lines, so a paragraph is every line until the next block.
    if (paragraph.length) blocks.push({ type: "paragraph", children: parseInline(paragraph.join("\n")) })
    paragraph = []
  }

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i]!
    if (!inQuote && line.startsWith(">>> ")) {
      flushParagraph()
      blocks.push({ type: "quote", children: parseLines([line.slice(4), ...lines.slice(i + 1)].join("\n"), true) })
      break
    }
    if (!inQuote && (line.startsWith("> ") || line === ">")) {
      flushParagraph()
      const quoted: string[] = []
      while (i < lines.length && (lines[i]!.startsWith("> ") || lines[i] === ">")) quoted.push(lines[i++]!.slice(2))
      i--
      blocks.push({ type: "quote", children: parseLines(quoted.join("\n"), true) })
      continue
    }
    const heading = HEADING.exec(line)
    if (heading) {
      flushParagraph()
      blocks.push({ type: "heading", level: heading[1]!.length as 1 | 2 | 3, children: parseInline(heading[2]!) })
      continue
    }
    const subtext = SUBTEXT.exec(line)
    if (subtext) {
      flushParagraph()
      blocks.push({ type: "subtext", children: parseInline(subtext[1]!) })
      continue
    }
    const bullet = BULLET.exec(line)
    const numbered = NUMBERED.exec(line)
    if (bullet || numbered) {
      flushParagraph()
      const ordered = !bullet
      const items: Inline[][] = []
      const start = numbered ? Number(numbered[1]) : 1
      while (i < lines.length) {
        const m = ordered ? NUMBERED.exec(lines[i]!) : BULLET.exec(lines[i]!)
        if (!m) break
        items.push(parseInline(ordered ? m[2]! : m[1]!))
        i++
      }
      i--
      blocks.push({ type: "list", ordered, start, items })
      continue
    }
    paragraph.push(line)
  }
  flushParagraph()
  return blocks
}

/**
 * Whether a message is only emoji (and spaces), and few enough that Discord
 * shows them big.
 */
export function isJumboEmoji(blocks: Block[]) {
  if (blocks.length !== 1 || blocks[0]!.type !== "paragraph") return false
  let count = 0
  for (const node of blocks[0]!.children) {
    if (node.type === "emoji") count += [...node.text.matchAll(EMOJI)].length
    else if (node.type === "customEmoji") count++
    else if (node.type !== "text" || node.text.trim()) return false
  }
  return count > 0 && count <= 30
}
