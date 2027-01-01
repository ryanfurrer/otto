/** Which messages Otto treats as talking to it: mentions, and replies to its own messages. */
import { describe, expect, test } from "vitest";
import { addressedToOtto, routeMention, type Addressed } from "./addressed";

const botId = "111";
const roleId = "222";
const say = (content: string, repliedTo?: "conversation" | "post" | null) =>
  addressedToOtto({ content, botId, roleId, repliedTo });

describe("mentions", () => {
  test("@Otto at the start, with the mention taken out", () => {
    expect(say("<@111> we should add  polls")).toEqual({
      how: "mention",
      text: "we should add polls",
      startsWithMention: true,
      asksMidMessage: false,
    });
  });

  test("the old <@!id> form and Otto's role count", () => {
    expect(say("<@!111> help")?.text).toBe("help");
    expect(say("<@&222> help")?.how).toBe("mention");
  });

  test("in the middle of other talk, it's not at the start", () => {
    expect(say("can someone summarize this <@111>")).toMatchObject({ how: "mention", startsWithMention: false });
  });

  test("only the mention counts as the start", () => {
    expect(say("<@111>")).toMatchObject({ how: "mention", text: "", startsWithMention: true });
  });

  test("a mention wins over a reply", () => {
    expect(say("<@111> bug: it broke", "post")?.how).toBe("mention");
  });

  test("no mention and no reply to Otto: not for Otto", () => {
    expect(say("we should add polls")).toBeNull();
    expect(say("we should add polls", null)).toBeNull();
    expect(say("<@333> we should add polls")).toBeNull();
  });
});

describe("replies to Otto without the @", () => {
  test("a reply to one of Otto's replies is a conversation", () => {
    expect(say("we should add an 'improvement' type", "conversation")).toEqual({
      how: "reply",
      text: "we should add an 'improvement' type",
      startsWithMention: false,
      asksMidMessage: false,
    });
  });

  test("a reply to something Otto posted on its own is a post reply", () => {
    expect(say("bug: this summary missed half the chat", "post")?.how).toBe("post-reply");
  });

  test.each(["thanks!", "thank you so much otto", "lol", "ok cool", "haha nice", "ty", "good bot", "no thanks"])(
    "small talk is left alone: %s",
    (text) => {
      expect(say(text, "conversation")).toBeNull();
    },
  );

  test("only emoji, or nothing (a sticker or a picture), is left alone", () => {
    expect(say("🔥🔥", "post")).toBeNull();
    expect(say("", "conversation")).toBeNull();
    expect(say("<:pog:123456> <a:dance:789>", "post")).toBeNull();
  });

  test("a reply that's only a link, or a laugh with one, is left alone", () => {
    expect(say("https://klipy.com/gifs/angry-goose-1", "conversation")).toBeNull();
    expect(say("lol https://tenor.com/view/angry-goose-gif-1", "conversation")).toBeNull();
    expect(say("is this you? https://tenor.com/view/angry-goose-gif-1", "conversation")?.how).toBe("reply");
  });

  test("a reply that talks to someone else is left alone", () => {
    expect(say("<@333> look at this", "post")).toBeNull();
    expect(say("<@&444> heads up", "conversation")).toBeNull();
  });
});

describe("routing", () => {
  // Stand-ins shaped like the real ones: help and feedback start the message, summarize can be anywhere.
  const commands = [
    { name: "help", pattern: /^(?:help|commands|what can you do)\b/i },
    { name: "feedback", pattern: /^bug\b/i },
    { name: "summarize", pattern: /\bsummar(?:y|ize|ise)\b\s*(\S+)?/i },
  ];
  /** The command's name, or what's left to try in order: "member reply", then "fallback". */
  const routed = (addressed: Addressed | null) => {
    const route = addressed && routeMention(addressed, commands);
    if (!route) return null;
    if (route.command) return route.command.name;
    return [route.memberReply && "member reply", route.fallback && "fallback"].filter(Boolean).join(", ");
  };

  test("a mention matches anywhere", () => {
    expect(routed(say("<@111> help"))).toBe("help");
    expect(routed(say("can you <@111> summarize this"))).toBe("summarize");
  });

  test("a matched command wins over member replies and the fallback", () => {
    expect(routed(say("<@111> summarize the last hour"))).toBe("summarize");
    expect(routed(say("lol <@111> summarize that"))).toBe("summarize");
  });

  test("a mention that matches nothing tries member replies, then the fallback if it starts the message", () => {
    expect(routed(say("<@111> how do I make a tracker?"))).toBe("member reply, fallback");
    expect(routed(say("<@111>"))).toBe("member reply, fallback");
  });

  test("the whole message goes along with a question further in, so the answer has its context", () => {
    expect(say("I really think the Mayans invented ice cream. Hey <@111>, what do you think?")?.text).toBe(
      "I really think the Mayans invented ice cream. Hey , what do you think?",
    );
  });

  test.each([
    "I really think the Mayans invented ice cream. Hey <@111>, what do you think?",
    "The Mayans invented ice cream. What do you think, <@111>?",
    "we've argued for an hour\n<@!111> settle this",
    "hey <@111> how do trackers work",
    "is this true <@&222>?!",
    "is this true <@111>",
    "lol no way. whats the capital of Peru <@111>",
    "Isn't that Tuesday, <@111> 😂",
    "<@333> says it's Tuesday. Hey <@111>, is it?",
    "> is it Tuesday\nis that right <@111>?",
    "hey there <@111>",
    "Good morning, <@111>!",
    "GOOD MORNING <@111>",
    "mornin' <@111>",
    "sup <@&222>",
    "hiya <@!111>",
    "heyyy <@111>",
    "helo <@111>",
    "hello again <@111>",
    "oh hi <@111>",
    "hey buddy <@111>",
    "good morning to you, my friend <@111> 😄",
    "happy new year <@111> 🎉",
    "hola <@111>",
    "hey<@111>",
    "👋 hey there 👋 <@111> 👋",
    "Good morning! ☀️ <@111>",
    "hey <:wave:123> <@111>",
    "hey there <@111> how do trackers work",
    "good morning <@111> and happy friday",
    "chat died again. hey there <@111>",
    "hey there is this true <@111>",
  ])("a sentence that speaks to Otto gets an answer: %s", (content) => {
    expect(routed(say(content))).toBe("member reply, fallback");
  });

  test.each([
    "ask <@111> how trackers work",
    "lol ask <@&222>",
    "It works now. <@111> thanks!",
    "I asked <@111> yesterday. Did you see it?",
    "when <@111> is wrong it's hilarious",
    "what a legend <@111>",
    "island time <@111>",
    "<@333> did you ask <@111>?",
    "saw it in <@111> https://example.com/?page=2",
    "> hey <@111>, is it Tuesday?\nno idea",
    ">>> it's Tuesday\nhey <@111>, is it?",
    "> hey there <@111>\nlol",
    "hey ask <@111>",
    "hey guys <@111> is broken",
    "hey man <@111> is down",
    "hey there's <@111>",
    "say hi to <@111>",
    "good morning everyone, <@111> is back",
    "hey there <@333>, meet <@111>",
    "good point <@111>",
    "happy to ask <@111>",
    "his <@111>",
    "history <@111>",
    "thank you <@111>",
    "ok <@111>",
    "lol <@111>",
  ])("talk about Otto only tries member replies: %s", (content) => {
    expect(routed(say(content))).toBe("member reply");
  });

  test("replies only run commands said first", () => {
    expect(routed(say("summarize the last hour", "conversation"))).toBe("summarize");
    expect(routed(say("bug: this missed half the chat", "post"))).toBe("feedback");
    expect(routed(say("thanks for the summary, it missed a bit", "post"))).toBeNull();
  });

  test("replies without the @ never set off member replies", () => {
    expect(routed(say("what about yesterday?", "conversation"))).toBe("fallback");
    expect(routed(say("what about yesterday?", "post"))).toBeNull();
  });
});
