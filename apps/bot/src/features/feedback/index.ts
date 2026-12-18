import {
  ApplicationCommandType,
  ContextMenuCommandBuilder,
  InteractionContextType,
  LabelBuilder,
  MessageFlags,
  ModalBuilder,
  SlashCommandBuilder,
  StringSelectMenuBuilder,
  TextDisplayBuilder,
  TextInputBuilder,
  TextInputStyle,
  type ChatInputCommandInteraction,
  type Message,
  type MessageContextMenuCommandInteraction,
} from "discord.js";
import { api, convex, errorMessage, secret } from "../../core/convex";
import { env } from "../../core/env";
import type { Feature, MentionCommand, MessageMenuCommand, SlashCommand } from "../../core/types";
import { command } from "../help";
import { ADDED_TO_EXISTING, followFiling } from "./follow";

type Kind = "idea" | "bug" | "other";

const NOTICE =
  "This goes to the people who make Otto, with your Discord name and this server's name. " +
  "Please don't include anything private.";
const THANKS = "Thanks! Your feedback is on its way to the people who make Otto.";

function kindPicker(defaultKind: Kind) {
  return new LabelBuilder().setLabel("What is it?").setStringSelectMenuComponent(
    new StringSelectMenuBuilder().setCustomId("kind").addOptions(
      { label: "An idea or feature request", value: "idea", default: defaultKind === "idea" },
      { label: "Something's broken", value: "bug", default: defaultKind === "bug" },
      { label: "Something else", value: "other", default: defaultKind === "other" },
    ),
  );
}

/** Show a form, wait for it, and send what they wrote. */
async function askAndSend(
  interaction: ChatInputCommandInteraction<"cached"> | MessageContextMenuCommandInteraction<"cached">,
  options: { title: string; noteLabel: string; noteRequired: boolean; quoted?: Message },
) {
  const modalId = `feedback:${interaction.id}`;
  const notice = options.quoted
    ? `${NOTICE} The message, its author's name and a few messages before it are included too.`
    : NOTICE;
  await interaction.showModal(
    new ModalBuilder()
      .setCustomId(modalId)
      .setTitle(options.title)
      .addTextDisplayComponents(new TextDisplayBuilder().setContent(notice))
      .addLabelComponents(
        kindPicker("idea"),
        new LabelBuilder()
          .setLabel(options.noteLabel)
          .setTextInputComponent(
            new TextInputBuilder()
              .setCustomId("note")
              .setStyle(TextInputStyle.Paragraph)
              .setMaxLength(1000)
              .setRequired(options.noteRequired),
          ),
      ),
  );

  const submitted = await interaction
    .awaitModalSubmit({ time: 15 * 60 * 1000, filter: (i) => i.customId === modalId })
    .catch(() => null);
  if (!submitted) return;

  const quoted = options.quoted;
  try {
    const id = await convex().mutation(api.feedback.submitFromBot, {
      secret: secret(),
      guildId: interaction.guildId,
      userId: interaction.user.id,
      userName: interaction.member.displayName,
      kind: (submitted.fields.getStringSelectValues("kind")[0] ?? "idea") as Kind,
      note: submitted.fields.getTextInputValue("note"),
      messageId: quoted?.id,
      quote: quoted && {
        authorName: quoted.member?.displayName ?? quoted.author.displayName,
        content: quotedText(quoted),
        url: quoted.url,
      },
      context: quoted && (await contextBefore(quoted)),
    });
    await submitted.reply({ content: THANKS, flags: MessageFlags.Ephemeral });
    followFiling(id, () => submitted.editReply({ content: ADDED_TO_EXISTING }));
  } catch (error) {
    await submitted.reply({ content: errorMessage(error), flags: MessageFlags.Ephemeral });
  }
}

/**
 * The few messages people sent before a quoted one, oldest first, so Claude
 * can tell what it's about when it writes the issue up. Messages by bots are
 * left out (the backend drops any marked `bot` too), so it reads a few extra
 * to still find `count`. Skipped if they can't be read.
 */
async function contextBefore(message: Message, count = 4) {
  const before = await message.channel.messages.fetch({ before: message.id, limit: count * 3 }).catch(() => null);
  if (!before) return undefined;
  return [...before.values()]
    .reverse()
    .filter((m) => !m.system && !m.author.bot)
    .slice(-count)
    .map((m) => ({
      authorName: m.member?.displayName ?? m.author.displayName,
      content: quotedText(m).slice(0, 400),
    }));
}

/** The message's text, with notes for what text can't carry. */
function quotedText(message: Message) {
  const parts = [message.content];
  for (const a of message.attachments.values()) parts.push(`[attachment: ${a.name}]`);
  for (const e of message.embeds) if (e.title || e.url) parts.push(`[embed: ${e.title ?? e.url}]`);
  return parts.filter(Boolean).join("\n") || "[no text]";
}

const feedbackCommand: SlashCommand = {
  data: new SlashCommandBuilder()
    .setName("feedback")
    .setDescription("Send an idea, a bug or other feedback to the people who make Otto.")
    .setContexts(InteractionContextType.Guild),
  execute: (interaction) =>
    askAndSend(interaction, { title: "Feedback for Otto", noteLabel: "Tell us about it", noteRequired: true }),
};

const sendAsFeedback: MessageMenuCommand = {
  data: new ContextMenuCommandBuilder()
    .setName("Send as feedback to Otto")
    .setType(ApplicationCommandType.Message)
    .setContexts(InteractionContextType.Guild),
  execute: (interaction) =>
    askAndSend(interaction, {
      title: "Send as feedback to Otto",
      noteLabel: "Anything to add? (optional)",
      noteRequired: false,
      quoted: interaction.targetMessage,
    }),
};

// Ideas go by many names: "feature", "feat", "feature-request", "request", "suggestion".
const KIND_WORDS = String.raw`bug(?:[\s-]+report)?|feat(?:ure)?(?:[\s-]+request)?|request|idea|suggestion|feedback`;

/**
 * "@Otto bug: …", "@Otto idea: …", "@Otto I found a bug when …", or a reply saying
 * "@Otto this is a bug" or "@Otto file that as a feature". It has to start the message,
 * so talking about bugs files nothing.
 */
const FEEDBACK_PATTERN = new RegExp(
  "^" +
    // "file that as a …", "send this as …": an instruction about the message they replied to.
    String.raw`(?<ask>(?:please\s+)?(?:file|log|send|report|submit|add|save)\s+(?:this|that|it)\s+(?:as|to)\s+)?` +
    // "I found a …", "this is a …": a sentence worth keeping whole.
    String.raw`(?<leadIn>(?:i\s+(?:have|found|got|think\s+i\s+found)|i've\s+(?:got|found)|here'?s|there'?s|this\s+is|that'?s|it'?s)\s+)?` +
    String.raw`(?:an?\s+|another\s+|some\s+|my\s+)?(?:new\s+|quick\s+|small\s+)?(?<word>${KIND_WORDS})\b\s*(?<separator>[:.,!\-–—]?)\s*(?<rest>[\s\S]*)$`,
  "i",
);

function kindOf(word: string): Kind {
  const w = word.toLowerCase();
  if (w.startsWith("bug")) return "bug";
  if (w === "feedback") return "other";
  return "idea";
}

const KIND_NAME: Record<Kind, string> = { bug: "bug report", idea: "idea", other: "feedback" };

/** Shorter than this, and not a reply, it's "I have feedback" rather than the feedback itself. */
const MIN_NOTE = 8;

function waysToSend(message: Message<true>) {
  return [
    "Happy to pass it on to the people who make Otto. You can:",
    "- Say it here, like `@Otto bug: what went wrong` or `@Otto idea: what you'd like`.",
    "- Reply to a message with `@Otto this is a bug` to send that message along.",
    `- Use ${command(message.guild, "feedback")} to fill in a form only you can see.`,
    "- Right-click any message, then **Apps → Send as feedback to Otto**.",
    `- Or pick **Send feedback** in your account menu on the [dashboard ↗](${env.dashboardUrl}).`,
  ].join("\n");
}

const feedbackMention: MentionCommand = {
  name: "feedback",
  pattern: FEEDBACK_PATTERN,
  async handle(message, match) {
    const { ask, leadIn, word, separator, rest } = match.groups!;
    const replied = message.reference?.messageId ? await message.fetchReference().catch(() => null) : null;
    const reply = (content: string) => message.reply({ content, allowedMentions: { parse: [], repliedUser: false } });

    if (rest.trim().length < MIN_NOTE && !replied) return reply(waysToSend(message));

    const kind = kindOf(word);
    // "bug: the leaderboard is empty" files "the leaderboard is empty". Sentences like
    // "I found a bug when …" or "feature request for dark mode" are kept whole.
    // "file that as a feature" is only about the replied-to message, so it adds no note.
    const note = ask ? rest.trim() : !leadIn && separator ? rest.trim() : match[0];
    try {
      const id = await convex().mutation(api.feedback.submitFromBot, {
        secret: secret(),
        guildId: message.guildId,
        userId: message.author.id,
        userName: message.member?.displayName ?? message.author.displayName,
        kind,
        note: note.slice(0, 1000),
        messageId: replied?.id,
        quote: replied
          ? {
              authorName: replied.member?.displayName ?? replied.author.displayName,
              content: quotedText(replied),
              url: replied.url,
            }
          : undefined,
        context: replied ? await contextBefore(replied) : undefined,
      });
      const included = replied
        ? "your Discord name, this server's name, and the message you replied to with a few before it"
        : "your Discord name and this server's name";
      const sent = await reply(`Thanks! I sent your ${KIND_NAME[kind]} to the people who make Otto.\n-# It includes ${included}.`);
      followFiling(id, () => sent.edit({ content: `${ADDED_TO_EXISTING}\n-# It includes ${included}.`, allowedMentions: { parse: [] } }));
      return sent;
    } catch (error) {
      return reply(errorMessage(error));
    }
  },
};

/**
 * Feedback for Otto's developer: /feedback, Apps → Send as feedback to Otto, and
 * "@Otto bug: …". Filed in Linear.
 */
export const feedback: Feature = {
  name: "feedback",
  commands: [feedbackCommand],
  messageMenus: [sendAsFeedback],
  mentions: [feedbackMention],
};
