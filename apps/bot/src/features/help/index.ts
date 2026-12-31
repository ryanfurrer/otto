import {
  EmbedBuilder,
  Events,
  InteractionContextType,
  MessageFlags,
  SlashCommandBuilder,
  type Guild,
} from "discord.js";
import type { FunctionReturnType } from "convex/server";
import { matchText } from "@repo/backend/convex/lib/pattern";
import { api, convex, isAdmin, secret } from "../../core/convex";
import { env } from "../../core/env";
import { canReplyIn } from "../../core/permissions";
import { on, type Feature, type MentionCommand } from "../../core/types";
import { suggestionOf } from "../feedback/intent";
import { offerFeedback } from "../feedback/offer";
import { answerMention } from "./answer";
import { chatReply, watchChatReplies } from "./chat-replies";
import { memberReply, refreshMemberName, refreshUserName, watchMemberReplies } from "./member-replies";

type HelpInfo = NonNullable<FunctionReturnType<typeof api.help.forGuild>>;

/**
 * A clickable command, like </kudos:123>, once Discord has given it an id.
 * Falls back to plain `/kudos` (for example right after the bot starts).
 */
export function command(guild: Guild, name: string) {
  const [base] = name.split(" ");
  const found =
    guild.client.application.commands.cache.find((c) => c.name === base) ??
    guild.commands.cache.find((c) => c.name === base);
  return found ? `</${name}:${found.id}>` : `\`/${name}\``;
}

function trackerLine(guild: Guild, t: HelpInfo["trackers"][number]) {
  const how =
    t.kind === "phrase"
      ? `counts messages that ${matchText(t, true)}`
      : t.kind === "soundboard"
        ? "counts who plays soundboard sounds in voice"
        : t.kind === "emojiUse"
          ? `counts who uses ${t.emojis.join(" or ")} in messages`
          : `counts reactions with ${t.emojis.join(" or ")}`;
  const who = t.restricted ? " (only some roles can use it)" : "";
  return `${t.emojiDisplay} **${t.name}**: ${how}${who}. Leaderboard: ${command(guild, t.key)}`;
}

/** The help embed. `managers` adds the setup commands: "@Otto help" always shows them, /help only to managers. */
export function helpEmbed(guild: Guild, info: HelpInfo, { managers }: { managers: boolean }) {
  const lines: string[] = [];
  if (info.trackers.length > 0) {
    lines.push("**Trackers** count reactions, phrases, emoji use or soundboard sounds and keep leaderboards.");
    lines.push(...info.trackers.map((t) => trackerLine(guild, t)));
    lines.push(`${command(guild, "stats")} shows anyone's counts.`);
  } else {
    lines.push("This server has no trackers yet.");
  }

  const embed = new EmbedBuilder()
    .setTitle(`What Otto does in ${info.name}`)
    .setDescription(lines.join("\n").slice(0, 4096))
    .setColor(0x5865f2);

  if (info.summaries) {
    const parts = [
      `${command(guild, "summarize")} sums up recent messages in a channel.`,
      "Or right-click or long-press a message, open Apps, and pick **Summarize from here** (it posts in the channel), or say `@Otto summarize`.",
    ];
    if (info.scheduledSummaries > 0) {
      parts.push(
        `Otto also posts ${info.scheduledSummaries === 1 ? "a scheduled summary" : `${info.scheduledSummaries} scheduled summaries`} here.`,
      );
    }
    embed.addFields({ name: "AI summaries", value: parts.join("\n") });
  }

  if (info.alertCount > 0) {
    embed.addFields({
      name: "Live alerts",
      value: `Otto posts when ${info.alertCount === 1 ? "a streamer this server follows goes" : `any of ${info.alertCount} streamers this server follows go`} live on Twitch or YouTube.`,
    });
  }

  embed.addFields({
    name: "Reminders",
    value:
      `${command(guild, "remind me")} sets one, or say \`@Otto remind me in 2 hours to stretch\`. ` +
      "To be reminded about a message, right-click or long-press it, open Apps, and pick **Remind me about this**. " +
      `Your [reminder settings](${env.dashboardUrl}/account#reminders) set where they go off and who sees Otto's reply.`,
  });

  if (info.personalActions) {
    embed.addFields({
      name: "Saving messages",
      value: `React 🔖 to a message to save it. Your saved messages are on [your saved board](${env.dashboardUrl}/me/saved), from every server.`,
    });
  }

  embed.addFields({
    name: "Feedback",
    value:
      "Found a bug, or have an idea or an improvement? " +
      `Say \`@Otto bug: …\`, \`@Otto idea: …\` or \`@Otto improvement: …\`, or use ${command(guild, "feedback")}.`,
  });

  const links = [
    `${command(guild, "dashboard")} links to this server's pages.`,
    `[Privacy policy](${env.dashboardUrl}/privacy) and [Terms of service](${env.dashboardUrl}/terms).`,
  ];
  if (info.leaderboardVisibility !== "managers") {
    links.unshift(`[Server Hub](${env.dashboardUrl}/hub/${guild.id}) has this server's leaderboards.`);
  }
  embed.addFields({ name: "Links", value: links.join("\n") });

  if (managers) {
    embed.addFields({
      name: "For server admins",
      value: [
        `Use ${command(guild, "setup")} or say \`@Otto set up …\` to add a tracker, live alert or scheduled summary with Otto in a thread.`,
        `${command(guild, "streams add")} adds a live alert, and ${command(guild, "auto-summary run")} posts a scheduled summary now.`,
        `Add or change trackers, summaries and settings on the [dashboard](${env.dashboardUrl}/g/${guild.id}).`,
      ].join("\n"),
    });
  }
  return embed;
}

async function helpInfo(guild: Guild, member?: { isAdmin: boolean; roleIds: string[] }) {
  return await convex().query(api.help.forGuild, { secret: secret(), guildId: guild.id, member });
}

const NOT_SET_UP = "Otto isn't set up in this server yet. Try again in a minute.";

async function replyToMention(message: Parameters<MentionCommand["handle"]>[0], intro?: string) {
  const info = await helpInfo(message.guild);
  await message.reply({
    content: info ? intro : NOT_SET_UP,
    embeds: info ? [helpEmbed(message.guild, info, { managers: true })] : [],
    allowedMentions: { parse: [], repliedUser: false },
  });
}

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
        const member = interaction.member;
        const info = await helpInfo(interaction.guild, {
          isAdmin: isAdmin(member),
          roleIds: member.roles.cache.filter((r) => r.id !== interaction.guildId).map((r) => r.id),
        });
        await interaction.reply({
          content: info ? undefined : NOT_SET_UP,
          embeds: info ? [helpEmbed(interaction.guild, info, { managers: info.canManage })] : [],
          flags: MessageFlags.Ephemeral,
        });
      },
    },
  ],
  mentions: [helpMention],
  chatReply,
  mentionMemberReply: memberReply,
  events: [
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
