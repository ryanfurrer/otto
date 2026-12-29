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
    expect(say("<@111>")).toEqual({ how: "mention", text: "", startsWithMention: true });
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

  test("a mid-message mention that matches nothing tries member replies only", () => {
    expect(routed(say("ask <@111> how trackers work"))).toBe("member reply");
    expect(routed(say("lol ask <@&222>"))).toBe("member reply");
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
