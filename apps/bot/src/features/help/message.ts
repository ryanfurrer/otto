import { ActionRowBuilder, ButtonBuilder, ButtonStyle, EmbedBuilder, type Guild } from "discord.js";
import type { FunctionReturnType } from "convex/server";
import { matchText } from "@repo/backend/convex/lib/pattern";
import type { api } from "../../core/convex";
import { env } from "../../core/env";

export type HelpInfo = NonNullable<FunctionReturnType<typeof api.help.forGuild>>;

const COLOR = 0x5865f2;
const BUTTON_PREFIX = "help:";
const BUTTONS_PER_ROW = 5;
const COMMANDS_SHOWN = 4;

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
      ? `messages that ${matchText(t, true)}`
      : t.kind === "soundboard"
        ? "who plays soundboard sounds in voice"
        : t.kind === "emojiUse"
          ? `who uses ${t.emojis.join(" or ")} in messages`
          : `reactions with ${t.emojis.join(" or ")}`;
  const who = t.restricted ? " (only some roles can use it)" : "";
  return `${t.emojiDisplay} **${t.name}** counts ${how}${who}. ${command(guild, t.key)}`;
}

function matchupLine(guild: Guild, m: HelpInfo["matchups"][number]) {
  return `${m.emojiDisplay} **${m.name}** is ${m.first} vs ${m.second}. ${command(guild, m.key)}`;
}

type Topic = {
  label: string;
  shows: (info: HelpInfo) => boolean;
  /** The topic's line in the first message: the one thing to try. */
  line?: (guild: Guild, info: HelpInfo) => string;
  /** What its button explains, as paragraphs. */
  explain: (guild: Guild, info: HelpInfo) => (string | false)[];
};

const TOPICS = {
  trackers: {
    label: "Trackers",
    shows: (info) => info.trackers.length > 0,
    line: (guild, { trackers, matchups }) => {
      const boards = [...trackers, ...matchups];
      const shown = boards.slice(0, COMMANDS_SHOWN).map((board) => command(guild, board.key));
      const more = boards.length - shown.length;
      return `**See who's ahead:** ${shown.join(" ")}${more > 0 ? ` and ${more} more` : ""}`;
    },
    explain: (guild, info) => [
      "They count what people do here and keep leaderboards.",
      info.trackers.map((t) => trackerLine(guild, t)).join("\n"),
      info.matchups.length > 0 &&
        ["Matchups compare two trackers and show who's ahead on each side.", ...info.matchups.map((m) => matchupLine(guild, m))].join("\n"),
      `${command(guild, "stats")} shows anyone's counts.`,
    ],
  },
  summaries: {
    label: "Summaries",
    shows: (info) => info.summaries,
    line: (guild) => `**Catch up on a channel:** ${command(guild, "summarize")}`,
    explain: (guild, { scheduledSummaries }) => [
      `${command(guild, "summarize")} sums up recent messages in a channel, or say \`@Otto summarize\`.`,
      "To start from a message, right-click or long-press it, open Apps, and pick **Summarize from here**. The summary posts in the channel.",
      scheduledSummaries > 0 &&
        `Otto also posts ${scheduledSummaries === 1 ? "a scheduled summary" : `${scheduledSummaries} scheduled summaries`} here.`,
    ],
  },
  reminders: {
    label: "Reminders",
    shows: () => true,
    line: (guild) => `**Get a reminder:** ${command(guild, "remind me")}`,
    explain: (guild) => [
      `${command(guild, "remind me")} sets one, or say \`@Otto remind me in 2 hours to stretch\`.`,
      "For a reminder about a message, right-click or long-press it, open Apps, and pick **Remind me about this**.",
      `Choose where reminders go off, and who sees Otto's reply, in your [reminder settings](${env.dashboardUrl}/account#reminders).`,
    ],
  },
  saving: {
    label: "Saving messages",
    shows: (info) => info.personalActions,
    line: () => "**Save a message:** react to it with 🔖",
    explain: () => [
      "React to a message with 🔖 to save it.",
      `Your [saved board](${env.dashboardUrl}/me/saved) has the messages you've saved in every server.`,
    ],
  },
  more: {
    label: "More",
    shows: () => true,
    explain: (guild, info) => [
      info.alertCount > 0 &&
        `**Live alerts:** Otto posts when ${info.alertCount === 1 ? "a streamer this server follows goes" : `any of ${info.alertCount} streamers this server follows go`} live on Twitch or YouTube.`,
      `**Feedback:** found a bug, or have an idea? Say \`@Otto bug: …\`, \`@Otto idea: …\` or \`@Otto improvement: …\`, or use ${command(guild, "feedback")}.`,
      info.leaderboardVisibility !== "managers" &&
        `**Server Hub:** this server's leaderboards are on [its page](${env.dashboardUrl}/hub/${guild.id}).`,
      `**This server's pages:** ${command(guild, "dashboard")} links to them.`,
      `[Privacy policy](${env.dashboardUrl}/privacy) and [Terms of service](${env.dashboardUrl}/terms)`,
    ],
  },
  admins: {
    label: "For server admins",
    shows: (info) => info.canManage,
    explain: (guild) => [
      `Use ${command(guild, "setup")} or say \`@Otto set up …\` to add a tracker, live alert or scheduled summary with Otto in a thread.`,
      `${command(guild, "streams add")} adds a live alert, and ${command(guild, "auto-summary run")} posts a scheduled summary now.`,
      `Add or change trackers, summaries and settings on the [dashboard](${env.dashboardUrl}/g/${guild.id}).`,
    ],
  },
} satisfies Record<string, Topic>;

export type TopicId = keyof typeof TOPICS;

const topics = Object.entries(TOPICS) as [TopicId, Topic][];

/** The topic a pressed button asks for, or null when the button isn't one of help's. */
export function helpTopicOf(customId: string): TopicId | null {
  if (!customId.startsWith(BUTTON_PREFIX)) return null;
  const id = customId.slice(BUTTON_PREFIX.length);
  return Object.hasOwn(TOPICS, id) ? (id as TopicId) : null;
}

/** One thing to try per topic, with a button for the rest of each. */
export function helpMessage(guild: Guild, info: HelpInfo) {
  const shown = topics.filter(([, topic]) => topic.shows(info));
  const embed = new EmbedBuilder()
    .setTitle(`What Otto does in ${info.name}`)
    .setDescription(shown.flatMap(([, topic]) => topic.line?.(guild, info) ?? []).join("\n"))
    .setColor(COLOR);
  const buttons = shown.map(([id, topic]) =>
    new ButtonBuilder().setCustomId(`${BUTTON_PREFIX}${id}`).setLabel(topic.label).setStyle(ButtonStyle.Secondary),
  );
  const components = [];
  for (let start = 0; start < buttons.length; start += BUTTONS_PER_ROW) {
    components.push(new ActionRowBuilder<ButtonBuilder>().addComponents(buttons.slice(start, start + BUTTONS_PER_ROW)));
  }
  return { embeds: [embed], components };
}

/** What a topic's button shows whoever pressed it. `info` is about them, not about whoever asked for help. */
export function helpTopic(guild: Guild, info: HelpInfo, id: TopicId) {
  const topic: Topic = TOPICS[id];
  if (!topic.shows(info)) {
    return {
      content: id === "admins" ? "Only this server's admins can see that." : "This server doesn't use that anymore.",
    };
  }
  const text = topic
    .explain(guild, info)
    .filter((part) => part !== false)
    .join("\n\n");
  return {
    embeds: [new EmbedBuilder().setTitle(topic.label).setDescription(text.slice(0, 4096)).setColor(COLOR)],
  };
}
