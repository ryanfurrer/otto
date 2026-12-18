/**
 * `insert` put into `text` where the selection is: it replaces the selected
 * part (or goes at the cursor when nothing is selected). `caret` is where the
 * cursor belongs afterwards, right after what was inserted. The offsets are
 * UTF-16 code units, as `selectionStart` and `selectionEnd` give them, and are
 * kept inside the text and apart from emoji, which are two code units.
 */
export function insertAtCursor(text: string, start: number, end: number, insert: string) {
  const clamp = (n: number) => Math.min(Math.max(Math.trunc(n) || 0, 0), text.length)
  let from = clamp(start)
  let to = clamp(end)
  if (to < from) [from, to] = [to, from]
  // A cut between the halves of a pair would leave half an emoji behind: move it out.
  const half = (n: number) => {
    const code = text.charCodeAt(n)
    return (
      n > 0 && code >= 0xdc00 && code <= 0xdfff && text.charCodeAt(n - 1) >= 0xd800 && text.charCodeAt(n - 1) <= 0xdbff
    )
  }
  const empty = from === to
  if (half(from)) from -= 1
  if (empty) to = from
  else if (half(to)) to += 1
  return { text: text.slice(0, from) + insert + text.slice(to), caret: from + insert.length }
}
