import {
  ApplicationCommandType,
  ContextMenuCommandBuilder,
  InteractionContextType,
  MessageFlags,
  SlashCommandBuilder,
  type ChatInputCommandInteraction,
  type Message,
  type MessageContextMenuCommandInteraction,
} from "discord.js";
import type { FunctionArgs, FunctionReturnType } from "convex/server";
import { RATING_EMOJI } from "@repo/backend/convex/lib/ratings";
import { summaryEmbed, summaryLinkRow } from "@repo/backend/convex/lib/summaryEmbed";
import { api, convex, errorMessage, secret } from "../../core/convex";
import type { Feature, MentionCommand, MessageMenuCommand, SlashCommand } from "../../core/types";
import { autoSummary } from "./schedules";

type Summary = FunctionReturnType<typeof api.summaries.summarize>;
type Mode = FunctionArgs<typeof api.summaries.summarize>["mode"];

const MAX_MESSAGES = 500;

const SINCE_CHOICES = [
  { name: "the last 30 minutes", value: 30 },
  { name: "the last hour", value: 60 },
  { name: "the last 3 hours", value: 180 },
  { name: "the last 6 hours", value: 360 },
  { name: "the last 12 hours", value: 720 },
  { name: "the last 24 hours", value: 1440 },
  { name: "the last 3 days", value: 4320 },
  { name: "the last 7 days", value: 10080 },
];

function embedFor(summary: Summary, channelId: string, mode: Mode) {
  return summaryEmbed(summary, channelId, {
    kept: mode.kind === "from" ? "first" : "latest",
    maxMessages: MAX_MESSAGES,
  });
}

// ------------------------------------------------------------ replies

/**
 * Let people rate a public summary: count it on the staff Ratings page and
 * add the "useful" and "not useful" reactions. Fire and forget: a failure
 * never gets in the way of the summary.
 */
function makeRateable(message: Message) {
  if (!message.inGuild()) return;
  void (async () => {
    await convex().mutation(api.ratings.register, {
      secret: secret(),
      messageId: message.id,
      guildId: message.guildId,
      channelId: message.channelId,
      feature: "summary",
    });
    await message.react(RATING_EMOJI.up);
    await message.react(RATING_EMOJI.down);
  })().catch((error) => console.warn("Couldn't make a summary rateable", error));
}

/**
 * Defer (publicly unless `private`), summarize, and post. Errors only go to the
 * person who asked, so "summaries are off" never lands in the channel.
 */
async function replyWithSummary(
  interaction: ChatInputCommandInteraction<"cached"> | MessageContextMenuCommandInteraction<"cached">,
  mode: Mode,
  isPrivate: boolean,
) {
  await interaction.deferReply(isPrivate ? { flags: MessageFlags.Ephemeral } : {});
  try {
    const summary = await summarizeFor(
      interaction.channelId,
      interaction.guildId,
      interaction.user.id,
      interaction.client.user.id,
      mode,
    );
    const reply = await interaction.editReply({
      embeds: [embedFor(summary, interaction.channelId, mode)],
      components: [summaryLinkRow(summary.firstUrl)],
      allowedMentions: { parse: [] },
    });
    if (!isPrivate) makeRateable(reply);
    return reply;
  } catch (error) {
    if (isPrivate) throw error; // The registry edits the private reply.
    await interaction.deleteReply().catch(() => {});
    return interaction.followUp({ content: errorMessage(error), flags: MessageFlags.Ephemeral });
  }
}

// ------------------------------------------------------------ commands

async function summarizeFor(channelId: string, guildId: string, userId: string, botId: string, mode: Mode) {
  return await convex().action(api.summaries.summarize, {
    secret: secret(),
    guildId,
    channelId,
    userId,
    mode,
    skipUserId: botId,
  });
}

const summarize: SlashCommand = {
  data: new SlashCommandBuilder()
    .setName("summarize")
    .setDescription("Summarize this channel's recent messages with AI.")
    .setContexts(InteractionContextType.Guild)
    .addIntegerOption((o) =>
      o
        .setName("since")
        .setDescription(`How far back to go (up to the latest ${MAX_MESSAGES} messages)`)
        .setRequired(true)
        .addChoices(...SINCE_CHOICES),
    )
    .addBooleanOption((o) => o.setName("private").setDescription("Only you see the summary (default: posted in the channel)")),

  async execute(interaction) {
    const sinceMinutes = interaction.options.getInteger("since", true);
    const isPrivate = interaction.options.getBoolean("private") ?? false;
    return replyWithSummary(interaction, { kind: "recent", sinceMinutes }, isPrivate);
  },
};

const summarizeFromHere: MessageMenuCommand = {
  data: new ContextMenuCommandBuilder()
    .setName("Summarize from here")
    .setType(ApplicationCommandType.Message)
    .setContexts(InteractionContextType.Guild),

  async execute(interaction) {
    return replyWithSummary(interaction, { kind: "from", messageId: interaction.targetId }, false);
  },
};

// ------------------------------------------------------------ @Otto summarize

/**
 * "@Otto summarize" (the latest messages), "@Otto summarize 2h" (a time span),
 * or as a reply to a message: everything from that message on. Replies publicly.
 */
function mentionMode(message: Message, arg: string | undefined): Mode {
  if (message.reference?.messageId) return { kind: "from", messageId: message.reference.messageId };
  const span = arg && /^(\d{1,3})\s*(m|min|mins|h|hr|hrs|d|day|days)$/i.exec(arg);
  if (span) {
    const unit = span[2].toLowerCase()[0];
    const minutes = Number(span[1]) * (unit === "m" ? 1 : unit === "h" ? 60 : 1440);
    return { kind: "recent", sinceMinutes: Math.min(Math.max(minutes, 1), 10080) };
  }
  return { kind: "recent" };
}

const summarizeMention: MentionCommand = {
  name: "summarize",
  pattern: /\bsummar(?:y|ize|ise)\b\s*(\S+)?/i,
  async handle(message, match) {
    const me = message.client.user;
    const mode = mentionMode(message, match[1]);
    await message.channel.sendTyping().catch(() => {});
    try {
      const summary = await summarizeFor(message.channelId, message.guildId, message.author.id, me.id, mode);
      const reply = await message.reply({
        embeds: [embedFor(summary, message.channelId, mode)],
        allowedMentions: { parse: [], repliedUser: false },
      });
      makeRateable(reply);
    } catch (error) {
      await message
        .reply({ content: errorMessage(error), allowedMentions: { parse: [], repliedUser: false } })
        .catch(() => {});
    }
  },
};

/** AI summaries: /summarize, Apps → Summarize from here, @Otto summarize, and /auto-summary. */
export const summaries: Feature = {
  name: "summaries",
  commands: [summarize, autoSummary],
  messageMenus: [summarizeFromHere],
  mentions: [summarizeMention],
};
