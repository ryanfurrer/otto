import { Events, InteractionContextType, MessageFlags, SlashCommandBuilder, type GuildMember } from "discord.js";
import { api, convex, errorMessage, memberAuth, secret } from "../../core/convex";
import { canReplyIn } from "../../core/permissions";
import { on, type Feature, type MentionCommand } from "../../core/types";
import { suggestionOf } from "../feedback/intent";
import { offerFeedback } from "../feedback/offer";
import { answerMention } from "./answer";
import { chatReply, watchChatReplies } from "./chat-replies";
import { helpMessage, helpTopic, helpTopicOf } from "./message";
import { memberReply, refreshMemberName, refreshUserName, watchMemberReplies } from "./member-replies";

/** What Otto does in this server, and whether `member` can manage it. */
async function helpInfo(guildId: string, member: GuildMember | null) {
  const auth = member && memberAuth(member);
  return await convex().query(api.help.forGuild, {
    secret: secret(),
    guildId,
    member: auth ? { isAdmin: auth.isAdmin, roleIds: auth.roleIds } : undefined,
  });
}

const NOT_SET_UP = "Otto isn't set up in this server yet. Try again in a minute.";

async function replyToMention(message: Parameters<MentionCommand["handle"]>[0], intro?: string) {
  const member = message.member ?? (await message.guild.members.fetch(message.author.id).catch(() => null));
  const info = await helpInfo(message.guildId, member);
  await message.reply({
    ...(info ? { content: intro, ...helpMessage(message.guild, info) } : { content: NOT_SET_UP }),
    allowedMentions: { parse: [], repliedUser: false },
  });
}

/** A topic button under the help message. Only whoever pressed it sees the reply, so it's checked against them. */
const topicPressed = on(Events.InteractionCreate, async (interaction) => {
  if (!interaction.isButton() || !interaction.inCachedGuild()) return;
  const topic = helpTopicOf(interaction.customId);
  if (!topic) return;
  try {
    const info = await helpInfo(interaction.guildId, interaction.member);
    await interaction.reply({
      ...(info ? helpTopic(interaction.guild, info, topic) : { content: NOT_SET_UP }),
      flags: MessageFlags.Ephemeral,
    });
  } catch (error) {
    await interaction.reply({ content: errorMessage(error), flags: MessageFlags.Ephemeral }).catch(() => {});
  }
});

const helpMention: MentionCommand = {
  name: "help",
  pattern: /^(?:help|commands|what can you do)\b/i,
  handle: (message) => replyToMention(message),
};

/**
 * /help, "@Otto help", and "@Otto <anything else>": a saved reply or AI answer
 * when there is one. When there isn't: an offer to send it as feedback if it
 * might be a suggestion ("can you add …"), else help. Replies to Otto without
 * the @ get an answer or the offer, never help, so chatting under Otto's
 * messages stays quiet. Before the fallback, a member reply may answer any
 * @Otto message no command matched, even one with the mention mid-message.
 */
export const help: Feature = {
  name: "help",
  commands: [
    {
      data: new SlashCommandBuilder()
        .setName("help")
        .setDescription("See what Otto does in this server.")
        .setContexts(InteractionContextType.Guild),
      async execute(interaction) {
        const info = await helpInfo(interaction.guildId, interaction.member);
        await interaction.reply({
          ...(info ? helpMessage(interaction.guild, info) : { content: NOT_SET_UP }),
          flags: MessageFlags.Ephemeral,
        });
      },
    },
  ],
  mentions: [helpMention],
  chatReply,
  mentionMemberReply: memberReply,
  events: [
    topicPressed,
    on(Events.ClientReady, () => watchMemberReplies(), true),
    on(Events.ClientReady, () => watchChatReplies(), true),
    // Keep names saved on member replies current (needs the Server Members intent).
    on(Events.GuildMemberUpdate, (_, member) => refreshMemberName(member)),
    on(Events.GuildMemberAvailable, (member) => refreshMemberName(member)),
    on(Events.UserUpdate, (_, user) => refreshUserName(user.client, user)),
  ],
  async mentionFallback(message, text, how) {
    if (!canReplyIn(message.channel)) return;
    if (!text) return replyToMention(message);
    if (await answerMention(message, text)) return;
    const suggestion = suggestionOf(text);
    if (suggestion) return offerFeedback(message, text, suggestion.kind);
    if (how !== "mention") return;
    await replyToMention(message, "I don't know how to do that yet. Here's what I can do:");
  },
};
