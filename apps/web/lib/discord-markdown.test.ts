import { describe, expect, test } from "vitest"

import { isJumboEmoji, parseInline, parseMessage } from "./discord-markdown"

const text = (value: string) => ({ type: "text", text: value })

describe("inline formatting", () => {
  test("plain text stays one run", () => {
    expect(parseInline("just words, nothing else")).toEqual([text("just words, nothing else")])
  })

  test("bold, italic, underline, strike and spoilers", () => {
    expect(parseInline("**bold**")).toEqual([{ type: "strong", children: [text("bold")] }])
    expect(parseInline("*italic*")).toEqual([{ type: "em", children: [text("italic")] }])
    expect(parseInline("_italic_")).toEqual([{ type: "em", children: [text("italic")] }])
    expect(parseInline("__under__")).toEqual([{ type: "underline", children: [text("under")] }])
    expect(parseInline("~~gone~~")).toEqual([{ type: "strike", children: [text("gone")] }])
    expect(parseInline("||secret||")).toEqual([{ type: "spoiler", children: [text("secret")] }])
  })

  test("formatting nests", () => {
    expect(parseInline("**bold *and italic***")).toEqual([
      { type: "strong", children: [text("bold "), { type: "em", children: [text("and italic")] }] },
    ])
  })

  test("text around formatting is kept", () => {
    expect(parseInline("a **b** c")).toEqual([text("a "), { type: "strong", children: [text("b")] }, text(" c")])
  })

  test("snake_case_names stay as typed", () => {
    expect(parseInline("call snake_case_name now")).toEqual([text("call snake_case_name now")])
  })

  test("unclosed marks show as typed", () => {
    expect(parseInline("2 * 3 = 6")).toEqual([text("2 * 3 = 6")])
    expect(parseInline("**not closed")).toEqual([text("**not closed")])
  })

  test("a backslash escapes a mark", () => {
    expect(parseInline("\\*not italic\\*")).toEqual([text("*"), text("not italic"), text("*")])
  })

  test("inline code isn't formatted inside", () => {
    expect(parseInline("run `**this**` now")).toEqual([text("run "), { type: "code", text: "**this**" }, text(" now")])
  })
})

describe("links", () => {
  test("a bare link", () => {
    expect(parseInline("see https://example.com")).toEqual([
      text("see "),
      { type: "link", url: "https://example.com", children: [text("https://example.com")] },
    ])
  })

  test("trailing punctuation belongs to the sentence", () => {
    expect(parseInline("go to https://example.com/a.")).toEqual([
      text("go to "),
      { type: "link", url: "https://example.com/a", children: [text("https://example.com/a")] },
      text("."),
    ])
  })

  test("a closing paren stays when the link opened one", () => {
    const [link] = parseInline("https://en.wikipedia.org/wiki/Otto_(name)")
    expect(link).toMatchObject({ type: "link", url: "https://en.wikipedia.org/wiki/Otto_(name)" })
  })

  test("a masked link", () => {
    expect(parseInline("[the **docs**](https://example.com/docs)")).toEqual([
      {
        type: "link",
        url: "https://example.com/docs",
        children: [text("the "), { type: "strong", children: [text("docs")] }],
      },
    ])
  })

  test("a link in angle brackets", () => {
    expect(parseInline("<https://example.com>")).toEqual([
      { type: "link", url: "https://example.com", children: [text("https://example.com")] },
    ])
  })

  test("only http and https become links", () => {
    expect(parseInline("[click](javascript:alert(1))")).toEqual([text("[click](javascript:alert(1))")])
  })
})

describe("Discord tokens", () => {
  test("mentions of people, roles and channels", () => {
    expect(parseInline("<@123> <@!456> <@&789> <#42>")).toEqual([
      { type: "user", id: "123" },
      text(" "),
      { type: "user", id: "456" },
      text(" "),
      { type: "role", id: "789" },
      text(" "),
      { type: "channel", id: "42" },
    ])
  })

  test("@everyone and @here", () => {
    expect(parseInline("@everyone hi")).toEqual([{ type: "everyone", text: "@everyone" }, text(" hi")])
    expect(parseInline("@here")).toEqual([{ type: "everyone", text: "@here" }])
  })

  test("slash commands", () => {
    expect(parseInline("</tracker add:123>")).toEqual([{ type: "command", name: "tracker add" }])
  })

  test("custom emoji, still and animated", () => {
    expect(parseInline("<:otto:111><a:wave:222>")).toEqual([
      { type: "customEmoji", animated: false, name: "otto", id: "111" },
      { type: "customEmoji", animated: true, name: "wave", id: "222" },
    ])
  })

  test("timestamps, in milliseconds, with Discord's default style", () => {
    expect(parseInline("<t:1700000000>")).toEqual([{ type: "timestamp", at: 1_700_000_000_000, style: "f" }])
    expect(parseInline("<t:1700000000:R>")).toEqual([{ type: "timestamp", at: 1_700_000_000_000, style: "R" }])
  })
})

describe("emoji", () => {
  test("emoji are split from text", () => {
    expect(parseInline("nice 🎉 job")).toEqual([text("nice "), { type: "emoji", text: "🎉" }, text(" job")])
  })

  test("joined emoji and flags stay whole", () => {
    expect(parseInline("👩‍💻🇺🇸")).toEqual([
      { type: "emoji", text: "👩‍💻" },
      { type: "emoji", text: "🇺🇸" },
    ])
  })

  test("symbols like © stay text", () => {
    expect(parseInline("© 2026")).toEqual([text("© 2026")])
  })
})

describe("blocks", () => {
  test("an empty message has no blocks", () => {
    expect(parseMessage("")).toEqual([])
  })

  test("lines stay in one paragraph, blank lines included", () => {
    expect(parseMessage("one\n\ntwo")).toEqual([{ type: "paragraph", children: [text("one\n\ntwo")] }])
  })

  test("headings and small text", () => {
    expect(parseMessage("# Big\n## Medium\n### Small\n-# tiny")).toEqual([
      { type: "heading", level: 1, children: [text("Big")] },
      { type: "heading", level: 2, children: [text("Medium")] },
      { type: "heading", level: 3, children: [text("Small")] },
      { type: "subtext", children: [text("tiny")] },
    ])
  })

  test("a hash without a space isn't a heading", () => {
    expect(parseMessage("#general")).toEqual([{ type: "paragraph", children: [text("#general")] }])
  })

  test("bulleted and numbered lists", () => {
    expect(parseMessage("- one\n* two")).toEqual([
      { type: "list", ordered: false, start: 1, items: [[text("one")], [text("two")]] },
    ])
    expect(parseMessage("3. three\n4. four")).toEqual([
      { type: "list", ordered: true, start: 3, items: [[text("three")], [text("four")]] },
    ])
  })

  test("quotes, line by line", () => {
    expect(parseMessage("> quoted\n> **still**\nafter")).toEqual([
      {
        type: "quote",
        children: [{ type: "paragraph", children: [text("quoted\n"), { type: "strong", children: [text("still")] }] }],
      },
      { type: "paragraph", children: [text("after")] },
    ])
  })

  test(">>> quotes the rest of the message", () => {
    expect(parseMessage("before\n>>> all\nof this")).toEqual([
      { type: "paragraph", children: [text("before")] },
      { type: "quote", children: [{ type: "paragraph", children: [text("all\nof this")] }] },
    ])
  })

  test("code blocks keep their text as typed", () => {
    expect(parseMessage("look:\n```js\nconst a = **1**\n```\ndone")).toEqual([
      { type: "paragraph", children: [text("look:")] },
      { type: "codeBlock", language: "js", text: "const a = **1**" },
      { type: "paragraph", children: [text("done")] },
    ])
  })

  test("a code block without a language", () => {
    expect(parseMessage("```\nplain\n```")).toEqual([{ type: "codeBlock", language: undefined, text: "plain" }])
  })
})

describe("jumbo emoji", () => {
  test("a message of only emoji shows big", () => {
    expect(isJumboEmoji(parseMessage("🎉 🎉 <:otto:1>"))).toBe(true)
  })

  test("any text makes them normal size", () => {
    expect(isJumboEmoji(parseMessage("yay 🎉"))).toBe(false)
  })

  test("more than 30 is too many", () => {
    expect(isJumboEmoji(parseMessage("🎉".repeat(30)))).toBe(true)
    expect(isJumboEmoji(parseMessage("🎉".repeat(31)))).toBe(false)
  })

  test("no emoji at all isn't jumbo", () => {
    expect(isJumboEmoji(parseMessage("   "))).toBe(false)
  })
})
