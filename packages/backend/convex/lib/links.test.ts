import { expect, test } from "vitest";
import { linksAsNotes, withoutLinks } from "./links";

test.each([
  ["https://klipy.com/gifs/angry-goose-1", "[posted a GIF]"],
  ["lol <https://media1.tenor.com/m/abc/angry-goose.gif> same", "lol [posted a GIF] same"],
  ["https://giphy.com/gifs/angry-goose-l0Hl\nhttps://cdn.example/goose.GIF?ex=1", "[posted a GIF]\n[posted a GIF]"],
  ["see https://example.com/angry-goose, ok?", "see [posted a link] ok?"],
  ["read [our rules](https://example.com/angry-goose) first", "read our rules [posted a link] first"],
  ["https://nottenor.com/angry-goose", "[posted a link]"],
])("Claude reads %j as %j", (text, read) => {
  expect(linksAsNotes(text)).toBe(read);
  expect(withoutLinks(text)).not.toMatch(/goose|http/i);
});

test("words around a link, and text that only looks like one, stay", () => {
  expect(withoutLinks("nice goose https://example.com/a").trim()).toBe("nice goose");
  expect(withoutLinks("[posted] (goose) and/or 1:2")).toBe("[posted] (goose) and/or 1:2");
});
