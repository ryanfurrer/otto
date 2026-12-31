/**
 * "@Otto what's this?" with images, or as a reply to a message with images: which
 * images Otto finds, what it fetches, and what Claude gets.
 */
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { api } from "./_generated/api";
import { messageImages, resizedImageUrl, type MessageImage } from "./lib/media";
import { addGuild, newBackend } from "./test.setup";

const SECRET = "test-bot-secret";
beforeEach(() => {
  vi.stubEnv("BOT_SECRET", SECRET);
  vi.stubEnv("ANTHROPIC_API_KEY", "sk-test");
});
afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

const upload = (name: string, host = "media.discordapp.net") => `https://${host}/attachments/1/2/${name}?ex=1&is=2&hm=3`;
const image = (name: string): MessageImage => ({ url: upload(name), width: 3136, height: 1568 });

type Block = { type: "text"; text: string } | { type: "image"; source: { media_type: string; data: string } };

/** Ask a question in reply to a message with these images, and `attached` on the question itself. `serve` answers the image requests. */
async function ask(images: MessageImage[], { aiAnswers = true, attached, serve = () => webp() }: { aiAnswers?: boolean; attached?: MessageImage[]; serve?: (url: URL) => Response } = {}) {
  const t = newBackend();
  await addGuild(t);
  await t.run(async (ctx) => {
    const guild = await ctx.db.query("guilds").first();
    await ctx.db.patch(guild!._id, { aiAnswers });
  });
  const fetched: string[] = [];
  let content: Block[] = [];
  vi.stubGlobal("fetch", async (input: RequestInfo | URL, init: RequestInit = {}) => {
    const url = new URL(input instanceof Request ? input.url : input);
    if (url.hostname !== "api.anthropic.com") {
      fetched.push(url.toString());
      return serve(url);
    }
    const body = JSON.parse(String(init.body));
    content = body.messages[0].content;
    return Response.json({
      id: "msg_1",
      type: "message",
      role: "assistant",
      model: body.model,
      content: [{ type: "text", text: JSON.stringify({ chatting: false, heat: "calm", lines: [], reply: "A cat." }) }],
      stop_reason: "end_turn",
      stop_sequence: null,
      usage: { input_tokens: 4000, output_tokens: 100 },
    });
  });
  const result = await t.action(api.replies.answer, {
    secret: SECRET,
    guildId: "g1",
    channelName: "general",
    userId: "u1",
    askerName: "Sam",
    question: "what's this?",
    recent: [],
    replyingTo: { name: "Ana", text: "" },
    replyingToImages: images,
    questionImages: attached,
  });
  const text = content.map((block) => (block.type === "text" ? block.text : "<image>")).join("");
  return { t, result, fetched, text, pictures: content.filter((block) => block.type === "image") };
}

const webp = (bytes = 3) => new Response(new Uint8Array(bytes), { headers: { "Content-Type": "image/webp" } });

test("Claude sees the image, shrunk, and its tokens count toward the server's costs", async () => {
  const { t, result, fetched, text, pictures } = await ask([image("cat.png")]);
  expect(result).toEqual({ kind: "ai", text: "A cat." });
  expect(fetched).toEqual([`${upload("cat.png")}&width=1568&height=784&format=webp`]);
  expect(pictures).toMatchObject([{ source: { media_type: "image/webp", data: "AAAA" } }]);
  expect(text).toContain("<replying_to>\nAna: [1 image attached]\n</replying_to>");
  expect(await t.run((ctx) => ctx.db.query("aiCalls").collect())).toMatchObject([
    { feature: "aiAnswer", guildId: "g1", inputTokens: 4000 },
  ]);
});

test("only the first two images are opened", async () => {
  const { fetched, pictures, text } = await ask(["1.png", "2.png", "3.png"].map(image));
  expect(fetched).toHaveLength(2);
  expect(pictures).toHaveLength(2);
  expect(text).toContain("[3 images attached, only the first 2 were opened]");
});

test("an image on the question itself is opened, and Claude is told which message each one is from", async () => {
  const { fetched, text } = await ask([image("reply.png")], { attached: [image("question.png")] });
  expect(fetched.map((url) => new URL(url).pathname)).toEqual(["/attachments/1/2/question.png", "/attachments/1/2/reply.png"]);
  expect(text).toContain("Attached to the question:<image>Attached to the message in <replying_to>:<image>");
  expect(text).toContain("what's this? [1 image attached]\n</question>");
});

test("the question's own images come first, and both messages share the two-image limit", async () => {
  const { fetched, text } = await ask([image("reply.png")], { attached: ["1.png", "2.png"].map(image) });
  expect(fetched).toHaveLength(2);
  expect(text).toContain("Ana: [1 image attached, not opened]");
  expect(text).toContain("what's this? [2 images attached]");
});

test("images aren't opened in a server with AI answers off", async () => {
  const { result, fetched } = await ask([image("cat.png")], { attached: [image("dog.png")], aiAnswers: false });
  expect(result).toEqual({ kind: "none" });
  expect(fetched).toEqual([]);
});

test.each([
  ["is gone", () => new Response("", { status: 404 })],
  ["isn't an image", () => new Response("<html>", { headers: { "Content-Type": "text/html" } })],
  ["is too big", () => webp(5 * 1024 * 1024 + 1)],
])("the question is still answered when an image %s", async (_, serve) => {
  const { result, pictures, text } = await ask([image("cat.png")], { serve });
  expect(result.kind).toBe("ai");
  expect(pictures).toHaveLength(0);
  expect(text).toContain("[1 image attached, 1 couldn't be opened]");
});

test("only Discord's image proxy is ever fetched", async () => {
  const elsewhere = ["https://evil.example/a.png", "http://media.discordapp.net/a.png", "https://media.discordapp.net.evil.example/a.png"];
  for (const url of elsewhere) expect(resizedImageUrl({ url, width: 10, height: 10 })).toBeNull();
  const { fetched } = await ask([{ url: elsewhere[0], width: 10, height: 10 }]);
  expect(fetched).toEqual([]);
});

test("small images keep their size", () => {
  const url = new URL(resizedImageUrl({ url: upload("a.png"), width: 400, height: 300 })!);
  expect([url.searchParams.get("width"), url.searchParams.get("height")]).toEqual(["400", "300"]);
});

test("a message's images are its uploaded pictures and linked pictures, not other files or link previews", () => {
  const file = (name: string, contentType: string | null) => ({ contentType, proxyURL: upload(name), width: 10, height: 20 });
  const thumbnail = { url: "https://i.example/a.png", proxy_url: "https://images-ext-1.discordapp.net/external/x/a.png", width: 30, height: 40 };
  expect(
    messageImages({
      attachments: [file("a.png", "image/png"), file("clip.mp4", "video/mp4"), file("notes", null)],
      embeds: [
        { type: "image", thumbnail },
        { type: "article", thumbnail },
      ],
    }),
  ).toEqual([
    { url: upload("a.png"), width: 10, height: 20 },
    { url: thumbnail.proxy_url, width: 30, height: 40 },
  ]);
});
