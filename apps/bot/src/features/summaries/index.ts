import {
  ActionRowBuilder,
  ApplicationCommandType,
  ButtonBuilder,
  ButtonStyle,
  ContextMenuCommandBuilder,
  EmbedBuilder,
  Events,
  InteractionContextType,
  MessageFlags,
  SlashCommandBuilder,
  type ButtonInteraction,
  type Message,
} from "discord.js";
import type { FunctionArgs, FunctionReturnType } from "convex/server";
import { api, convex, errorMessage, secret } from "../../core/convex";
import { UserError } from "../../core/errors";
import { on, type Feature, type MessageMenuCommand, type SlashCommand } from "../../core/types";

type Summary = FunctionReturnType<typeof api.summaries.summarize>;
type Mode = FunctionArgs<typeof api.summaries.summarize>["mode"];

const COLOR = 0x8e7ab5;
const SHARE_PREFIX = "summary-share:";
/** Summaries kept for the Share button. Discord's own limit on editing the reply is 15 minutes. */
const SHARE_TTL_MS = 15 * 60 * 1000;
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

function plural(n: number, word: string) {
  return `${n.toLocaleString("en-US")} ${word}${n === 1 ? "" : "s"}`;
}

function summaryEmbed(summary: Summary, channelId: string, mode: Mode) {
  const first = Math.floor(summary.firstAt / 1000);
  const last = Math.floor(summary.lastAt / 1000);
  const capNote = !summary.capped
    ? ""
    : mode.kind === "from"
      ? ` (only the first ${MAX_MESSAGES}, the most one summary reads)`
      : ` (only the latest ${MAX_MESSAGES}, the most one summary reads)`;
  const scope = `-# ${plural(summary.messageCount, "message")} in <#${channelId}>, from <t:${first}:R> to <t:${last}:R>${capNote}`;

  return new EmbedBuilder()
    .setColor(COLOR)
    .setTitle("Summary")
    .setURL(summary.firstUrl)
    .setDescription(`${summary.overview}\n\n${scope}`.slice(0, 4096))
    .addFields(
      summary.topics.map((topic) => ({
        name: topic.title.slice(0, 256) || "Topic",
        value: (
          topic.summary +
          (topic.links.length ? `\nJump: ${topic.links.map((url, i) => `[${i + 1}](${url})`).join(", ")}` : "")
        ).slice(0, 1024),
      })),
    )
    .setFooter({ text: "AI summary by Claude. It can get things wrong." });
}

// ------------------------------------------------------------ sharing

const pending = new Map<string, { embed: EmbedBuilder; userId: string; expires: number }>();

function rememberForSharing(key: string, embed: EmbedBuilder, userId: string) {
  const now = Date.now();
  for (const [k, entry] of pending) if (entry.expires < now) pending.delete(k);
  pending.set(key, { embed, userId, expires: now + SHARE_TTL_MS });
}

function replyComponents(key: string, firstUrl: string) {
  return [
    new ActionRowBuilder<ButtonBuilder>().addComponents(
      new ButtonBuilder().setCustomId(SHARE_PREFIX + key).setLabel("Share in channel").setStyle(ButtonStyle.Primary),
      new ButtonBuilder().setLabel("Go to the first message").setStyle(ButtonStyle.Link).setURL(firstUrl),
    ),
  ];
}

async function share(interaction: ButtonInteraction) {
  const key = interaction.customId.slice(SHARE_PREFIX.length);
  const entry = pending.get(key);
  if (!entry || entry.expires < Date.now() || entry.userId !== interaction.user.id) {
    return interaction.reply({
      content: "This summary has expired. Run `/summarize` again to share a fresh one.",
      flags: MessageFlags.Ephemeral,
    });
  }
  const channel = interaction.channel;
  if (!channel?.isSendable()) {
    return interaction.reply({ content: "I can't post in this channel.", flags: MessageFlags.Ephemeral });
  }
  try {
    await channel.send({
      content: `<@${interaction.user.id}> shared a summary:`,
      embeds: [entry.embed],
      allowedMentions: { parse: [] },
    });
  } catch {
    return interaction.reply({
      content: "I couldn't post here. Give me Send Messages and Embed Links in this channel.",
      flags: MessageFlags.Ephemeral,
    });
  }
  pending.delete(key);
  return interaction.update({ content: "Shared in the channel.", components: [] });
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
    .setDescription("Summarize this channel's recent messages with AI. Only you see it unless you share it.")
    .setContexts(InteractionContextType.Guild)
    .addIntegerOption((o) =>
      o
        .setName("messages")
        .setDescription("How many recent messages (default 100)")
        .setMinValue(10)
        .setMaxValue(MAX_MESSAGES),
    )
    .addIntegerOption((o) =>
      o
        .setName("since")
        .setDescription(`Everything from a time period (up to ${MAX_MESSAGES} messages)`)
        .addChoices(...SINCE_CHOICES),
    ),

  async execute(interaction) {
    const count = interaction.options.getInteger("messages") ?? undefined;
    const sinceMinutes = interaction.options.getInteger("since") ?? undefined;
    if (count !== undefined && sinceMinutes !== undefined) {
      throw new UserError("Pick either `messages` or `since`, not both.");
    }
    await interaction.deferReply({ flags: MessageFlags.Ephemeral });
    const mode: Mode = { kind: "recent", count, sinceMinutes };
    const summary = await summarizeFor(
      interaction.channelId,
      interaction.guildId,
      interaction.user.id,
      interaction.client.user.id,
      mode,
    );
    const embed = summaryEmbed(summary, interaction.channelId, mode);
    rememberForSharing(interaction.id, embed, interaction.user.id);
    return interaction.editReply({ embeds: [embed], components: replyComponents(interaction.id, summary.firstUrl) });
  },
};

const summarizeFromHere: MessageMenuCommand = {
  data: new ContextMenuCommandBuilder()
    .setName("Summarize from here")
    .setType(ApplicationCommandType.Message)
    .setContexts(InteractionContextType.Guild),

  async execute(interaction) {
    await interaction.deferReply({ flags: MessageFlags.Ephemeral });
    const mode: Mode = { kind: "from", messageId: interaction.targetId };
    const summary = await summarizeFor(
      interaction.channelId,
      interaction.guildId,
      interaction.user.id,
      interaction.client.user.id,
      mode,
    );
    const embed = summaryEmbed(summary, interaction.channelId, mode);
    rememberForSharing(interaction.id, embed, interaction.user.id);
    return interaction.editReply({ embeds: [embed], components: replyComponents(interaction.id, summary.firstUrl) });
  },
};

// ------------------------------------------------------------ @Otto summarize

/**
 * "@Otto summarize" (100 messages), "@Otto summarize 200", "@Otto summarize 2h",
 * or as a reply to a message: everything from that message on. Replies publicly.
 */
function mentionMode(message: Message, arg: string | undefined): Mode {
  if (message.reference?.messageId) return { kind: "from", messageId: message.reference.messageId };
  const count = arg && /^\d{1,4}$/.test(arg) ? Number(arg) : undefined;
  if (count) return { kind: "recent", count: Math.min(Math.max(count, 10), MAX_MESSAGES) };
  const span = arg && /^(\d{1,3})\s*(m|min|mins|h|hr|hrs|d|day|days)$/i.exec(arg);
  if (span) {
    const unit = span[2].toLowerCase()[0];
    const minutes = Number(span[1]) * (unit === "m" ? 1 : unit === "h" ? 60 : 1440);
    return { kind: "recent", sinceMinutes: Math.min(Math.max(minutes, 1), 10080) };
  }
  return { kind: "recent" };
}

async function onMention(message: Message) {
  if (!message.inGuild() || message.author.bot) return;
  const me = message.client.user;
  if (!new RegExp(`<@!?${me.id}>`).test(message.content)) return;
  const words = message.content.replace(/<@!?\d+>/g, " ");
  const match = /\bsummar(?:y|ize|ise)\b\s*(\S+)?/i.exec(words);
  if (!match) return;

  const mode = mentionMode(message, match[1]);
  await message.channel.sendTyping().catch(() => {});
  try {
    const summary = await summarizeFor(message.channelId, message.guildId, message.author.id, me.id, mode);
    await message.reply({
      embeds: [summaryEmbed(summary, message.channelId, mode)],
      allowedMentions: { parse: [], repliedUser: false },
    });
  } catch (error) {
    await message
      .reply({ content: errorMessage(error), allowedMentions: { parse: [], repliedUser: false } })
      .catch(() => {});
  }
}

/** AI summaries: /summarize, Apps → Summarize from here, and @Otto summarize. */
export const summaries: Feature = {
  name: "summaries",
  commands: [summarize],
  messageMenus: [summarizeFromHere],
  events: [
    on(Events.MessageCreate, onMention),
    on(Events.InteractionCreate, async (interaction) => {
      if (interaction.isButton() && interaction.customId.startsWith(SHARE_PREFIX)) await share(interaction);
    }),
  ],
};
