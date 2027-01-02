/**
 * "@Otto what's this?" with images, or as a reply to a message with images: which
 * images Otto finds, what it fetches, and what Claude gets.
 */
import sharp from "sharp";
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
async function ask(images: MessageImage[], { aiAnswers = true, attached, replyingTo = { name: "Ana", text: "" }, serve = () => webp() }: { aiAnswers?: boolean; attached?: MessageImage[]; replyingTo?: { name: string; text: string; own?: boolean; chatLine?: boolean; bot?: boolean }; serve?: (url: URL) => Response } = {}) {
  const t = newBackend();
  await addGuild(t);
  await t.run(async (ctx) => {
    const guild = await ctx.db.query("guilds").first();
    await ctx.db.patch(guild!._id, { aiAnswers });
  });
  const fetched: string[] = [];
  let content: Block[] = [];
  let effort = "";
  vi.stubGlobal("fetch", async (input: RequestInfo | URL, init: RequestInit = {}) => {
    const url = new URL(input instanceof Request ? input.url : input);
    if (url.hostname !== "api.anthropic.com") {
      fetched.push(url.toString());
      return serve(url);
    }
    const body = JSON.parse(String(init.body));
    content = body.messages[0].content;
    effort = body.output_config.effort;
    return Response.json({
      id: "msg_1",
      type: "message",
      role: "assistant",
      model: body.model,
      content: [{ type: "text", text: JSON.stringify({ chatting: false, heat: "calm", lines: [], take: "none", votes: [], tally: [], reply: "A cat." }) }],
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
    replyingTo,
    replyingToImages: images,
    questionImages: attached,
  });
  const text = content.map((block) => (block.type === "text" ? block.text : "<image>")).join("");
  return { t, result, fetched, text, effort, pictures: content.filter((block) => block.type === "image") };
}

const webp = (bytes = 3) => new Response(new Uint8Array(bytes), { headers: { "Content-Type": "image/webp" } });

test("Claude sees the image, shrunk, and its tokens count toward the server's costs", async () => {
  const { t, result, fetched, text, pictures } = await ask([image("cat.png")]);
  expect(result).toEqual({ kind: "ai", text: "A cat.", effort: "low" });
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

/** Two moments: white for a second, then black for a second. */
const blink = () =>
  sharp(Buffer.concat([Buffer.alloc(64 * 64, 255), Buffer.alloc(64 * 64, 0)]), { raw: { width: 64, height: 128, channels: 1, pageHeight: 64 } })
    .webp({ delay: [1000, 1000] })
    .toBuffer();

test("for a GIF, Claude gets its moments in order, with their times", async () => {
  const moving = new Uint8Array(await blink());
  const { fetched, text, pictures } = await ask([image("cat.png")], {
    attached: [{ ...image("goose.gif"), gif: true }],
    serve: (url) => (url.searchParams.has("animated") ? new Response(moving) : webp()),
  });
  expect(fetched).toContain(`${upload("goose.gif")}&width=480&height=240&format=webp&animated=true`);
  expect(text).toContain(
    "Attached to the question (a GIF that lasts 2.0 seconds, as 2 moments from it, in order):At 0.0 seconds:<image>At 1.0 seconds:<image>",
  );
  expect(text).toContain("Attached to the message in <replying_to>:<image>");
  expect(pictures).toHaveLength(3);
});

test("Claude thinks harder about a GIF than about a still picture", async () => {
  const moving = new Uint8Array(await blink());
  const serve = (url: URL) => (url.searchParams.has("animated") ? new Response(moving) : webp());
  const aboutGif = await ask([{ ...image("goose.gif"), gif: true }], { serve });
  expect([aboutGif.effort, aboutGif.result]).toEqual(["medium", { kind: "ai", text: "A cat.", effort: "medium" }]);
  const aboutPicture = await ask([image("cat.png")], { serve });
  expect([aboutPicture.effort, aboutPicture.result]).toEqual(["low", { kind: "ai", text: "A cat.", effort: "low" }]);
});

test.each([
  ["can't be fetched", () => new Response("", { status: 415 })],
  ["takes too long", () => { throw new DOMException("Timed out", "TimeoutError"); }],
  ["can't be read", () => webp()],
  ["is too big", () => webp(8 * 1024 * 1024 + 1)],
])("when a whole GIF %s, Claude gets its first frame and is told so", async (_, animated) => {
  const { text, pictures } = await ask([], {
    attached: [{ ...image("goose.gif"), gif: true }],
    serve: (url) => (url.searchParams.has("animated") ? animated() : webp()),
  });
  expect(text).toContain("Attached to the question (a GIF, and you only see its first frame: say so if they ask about the rest):<image>");
  expect(pictures).toHaveLength(1);
});

test("a joke Otto made, answered with a picture, goes to the answer that can look at it", async () => {
  const joke = { name: "Otto", text: "Honk.", bot: true, own: true, chatLine: true };
  const { pictures, text } = await ask([], { attached: [image("goose.png")], replyingTo: joke });
  expect(pictures).toHaveLength(1);
  expect(text).toContain("Otto (you): Honk.");
});

test("a message's images are its uploaded pictures, linked pictures and GIFs, not other files or link previews", () => {
  const file = (name: string, contentType: string | null) => ({ contentType, proxyURL: upload(name), width: 10, height: 20 });
  const thumbnail = { url: "https://i.example/a.png", proxy_url: "https://images-ext-1.discordapp.net/external/x/a.png", width: 30, height: 40 };
  expect(
    messageImages({
      attachments: [file("a.png", "image/png"), file("clip.mp4", "video/mp4"), file("notes", null)],
      embeds: [
        { type: "image", thumbnail },
        { type: "article", thumbnail },
        { type: "video", thumbnail },
        { type: "gifv", thumbnail },
      ],
    }),
  ).toEqual([
    { url: upload("a.png"), width: 10, height: 20 },
    { url: thumbnail.proxy_url, width: 30, height: 40 },
    { url: thumbnail.proxy_url, width: 30, height: 40, gif: true },
  ]);
});
