/**
 * "Write with AI" for how Otto should sound: a description drafted from how
 * members talk in channels a manager picks. The messages are read from Discord
 * for this one request, like a summary, and never stored. Nothing is saved: the
 * dashboard shows the draft, and the manager decides.
 */
import { v } from "convex/values";
import { internal } from "./_generated/api";
import { internalMutation } from "./_generated/server";
import { reserveSuggestion } from "./aiHelpers";
import { aiSettings } from "./lib/aiFeatures";
import { claudeConfigured, writePersonality } from "./lib/claude";
import { everyoneCanView } from "./lib/discord";
import { fail, getGuild, managerAction } from "./lib/functions";
import { MAX_PERSONALITY_NOTES } from "./lib/personality";
import { DRAFT_CHAT, learnableChat, namesAndQuotes } from "./lib/personalityDraft";
import { accessError, fetchRecent } from "./summaries";

const ATTEMPTS = 2;

export const reserve = internalMutation({
  args: { guildId: v.string(), userId: v.string() },
  handler: async (ctx, { guildId, userId }) => {
    const guild = await getGuild(ctx, guildId);
    if (!guild?.active) fail("NOT_FOUND", "Otto isn't set up in this server.");
    if (!aiSettings(guild).aiAnswers) fail("NOT_ENABLED", "AI answers are off in this server. Turn them on first.");
    await reserveSuggestion(ctx, { guildId, userId });
  },
});

export const write = managerAction({
  args: {
    channelIds: v.array(v.string()),
    /** The last draft, so another try comes out different. */
    current: v.optional(v.string()),
  },
  handler: async (ctx, args): Promise<{ description: string }> => {
    if (!claudeConfigured()) fail("NOT_CONFIGURED", "AI suggestions aren't set up on this bot.");
    const channelIds = [...new Set(args.channelIds)];
    if (channelIds.length === 0) fail("INVALID", "Pick a channel to read first.");
    if (channelIds.length > DRAFT_CHAT.channels) fail("INVALID", `Pick ${DRAFT_CHAT.channels} channels at most.`);
    await ctx.runMutation(internal.personalityDraft.reserve, { guildId: args.guildId, userId: ctx.actor.discordId });

    const open = await Promise.all(channelIds.map((id) => everyoneCanView(args.guildId, id).catch(accessError)));
    if (open.includes(false)) fail("NO_ACCESS", "Otto only reads channels everyone in the server can see. Pick another one.");
    const perChannel = Math.floor(DRAFT_CHAT.messages / channelIds.length);
    const read = await Promise.all(channelIds.map((id) => fetchRecent(id, perChannel)));
    const chat = learnableChat(read.flatMap(({ messages }) => messages));
    if (chat.lines.length < DRAFT_CHAT.minMessages || chat.people < DRAFT_CHAT.minPeople) {
      fail(
        "TOO_LITTLE_CHAT",
        `There isn't enough recent chat to go on. Otto needs at least ${DRAFT_CHAT.minMessages} messages from ${DRAFT_CHAT.minPeople} or more people, not counting bots or messages about Otto.`,
      );
    }

    let avoid: string[] = [];
    for (let attempt = 0; attempt < ATTEMPTS; attempt++) {
      const { description, names } = await writePersonality(
        { lines: chat.lines, current: args.current?.trim().slice(0, MAX_PERSONALITY_NOTES) || undefined, avoid },
        { ctx, feature: "aiSuggestion", guildId: args.guildId },
      );
      avoid = namesAndQuotes(description, { lines: chat.lines, names: [...chat.names, ...names] });
      if (description && description.length <= MAX_PERSONALITY_NOTES && avoid.length === 0) return { description };
    }
    fail("UNAVAILABLE", "The AI couldn't write one from this chat. Try again, or write your own.");
  },
});
