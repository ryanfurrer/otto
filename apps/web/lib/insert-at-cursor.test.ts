import { describe, expect, test } from "vitest"
import { insertAtCursor } from "./insert-at-cursor"

describe("insertAtCursor", () => {
  test("puts the emoji at the cursor and moves the cursor after it", () => {
    expect(insertAtCursor("Hello world", 5, 5, "🙂")).toEqual({ text: "Hello🙂 world", caret: 7 })
  })

  test("replaces the selected text", () => {
    expect(insertAtCursor("Hello world", 6, 11, "🙂")).toEqual({ text: "Hello 🙂", caret: 8 })
  })

  test("works at the start, the end and in empty text", () => {
    expect(insertAtCursor("hi", 0, 0, "🙂").text).toBe("🙂hi")
    expect(insertAtCursor("hi", 2, 2, "🙂").text).toBe("hi🙂")
    expect(insertAtCursor("", 0, 0, "🙂")).toEqual({ text: "🙂", caret: 2 })
  })

  test("a custom emoji goes in as its token", () => {
    const token = "<:kudos:123456789012345678>"
    const { text, caret } = insertAtCursor("Thanks ", 7, 7, token)
    expect(text).toBe(`Thanks ${token}`)
    expect(caret).toBe(text.length)
  })

  test("a backwards selection and out-of-range offsets are fixed up", () => {
    expect(insertAtCursor("abcdef", 4, 2, "X").text).toBe("abXef")
    expect(insertAtCursor("abc", 99, 99, "X").text).toBe("abcX")
    expect(insertAtCursor("abc", -5, -1, "X").text).toBe("Xabc")
  })

  test("never cuts an existing emoji in half", () => {
    // "a🙂b": the emoji is code units 1 and 2. A cursor between them lands before it.
    expect(insertAtCursor("a🙂b", 2, 2, "X").text).toBe("aX🙂b")
    expect(insertAtCursor("a🙂b", 0, 2, "X").text).toBe("Xb")
  })
})
