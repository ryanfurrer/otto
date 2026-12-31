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
import { authorName } from "../../core/members";
import { canReplyIn } from "../../core/permissions";
import type { Feature, MentionCommand, MessageMenuCommand, SlashCommand } from "../../core/types";
import { command } from "../help/message";
import { ADDED_TO_EXISTING, followFiling } from "./follow";
import { FEEDBACK_PATTERN, kindOf, SUGGESTION_PATTERN, guessKind, type Kind } from "./intent";
import { offerFeedback } from "./offer";
import { addedText, contextBefore, quotedText, sendFromMessage, sentText } from "./send";

const NOTICE =
  "This goes to the people who make Otto, with your Discord name and this server's name. " +
  "Leave out anything private.";
const THANKS = "Thanks! Your feedback is on its way to the people who make Otto.";

function kindPicker(defaultKind: Kind) {
  return new LabelBuilder()
    .setLabel("What is it?")
    .setStringSelectMenuComponent(
      new StringSelectMenuBuilder().setCustomId("kind").addOptions(
        {
          label: "An idea or feature request",
          description: "Something new Otto doesn't do yet",
          value: "idea",
          default: defaultKind === "idea",
        },
        {
          label: "An improvement",
          description: "Make something Otto already does better",
          value: "improvement",
          default: defaultKind === "improvement",
        },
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
    // First, so it loads the server nicknames the quote uses too.
    const context = quoted && (await contextBefore(quoted));
    const id = await convex().mutation(api.feedback.submitFromBot, {
      secret: secret(),
      guildId: interaction.guildId,
      userId: interaction.user.id,
      userName: interaction.member.displayName,
      kind: (submitted.fields.getStringSelectValues("kind")[0] ?? "idea") as Kind,
      note: submitted.fields.getTextInputValue("note"),
      messageId: quoted?.id,
      quote: quoted && {
        authorName: authorName(quoted),
        content: quotedText(quoted),
        url: quoted.url,
      },
      context,
    });
    await submitted.reply({ content: THANKS, flags: MessageFlags.Ephemeral });
    followFiling(id, () => submitted.editReply({ content: ADDED_TO_EXISTING }));
  } catch (error) {
    await submitted.reply({ content: errorMessage(error), flags: MessageFlags.Ephemeral });
  }
}

const feedbackCommand: SlashCommand = {
  data: new SlashCommandBuilder()
    .setName("feedback")
    .setDescription("Send an idea, an improvement, a bug or other feedback to the people who make Otto.")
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

/** Shorter than this, and not a reply, it's "I have feedback" rather than the feedback itself. */
const MIN_NOTE = 8;

function waysToSend(message: Message<true>) {
  return [
    "Happy to pass it on to the people who make Otto. You can:",
    "- Say it here, like `@Otto bug: what went wrong`, `@Otto idea: something new` or `@Otto improvement: what could be better`.",
    "- Reply to a message with `@Otto this is a bug` to send that message along.",
    `- Use ${command(message.guild, "feedback")} to fill in a form only you can see.`,
    "- Right-click or long-press any message, open Apps, and pick **Send as feedback to Otto**.",
    `- Or pick **Send feedback** in your account menu on the [dashboard](${env.dashboardUrl}).`,
  ].join("\n");
}

const feedbackMention: MentionCommand = {
  name: "feedback",
  worksWithoutReplying: true,
  pattern: FEEDBACK_PATTERN,
  async handle(message, match) {
    const { ask, leadIn, word, separator, rest } = match.groups!;
    const replied = message.reference?.messageId ? await message.fetchReference().catch(() => null) : null;
    const reply = async (content: string) =>
      canReplyIn(message.channel)
        ? await message.reply({ content, allowedMentions: { parse: [], repliedUser: false } })
        : null;

    if (rest.trim().length < MIN_NOTE && !replied) return reply(waysToSend(message));

    const kind = kindOf(word);
    // "bug: the leaderboard is empty" files "the leaderboard is empty". Sentences like
    // "I found a bug when …" or "feature request for dark mode" are kept whole.
    // "file that as a feature" is only about the replied-to message, so it adds no note.
    const note = ask ? rest.trim() : !leadIn && separator ? rest.trim() : match[0];
    try {
      const id = await sendFromMessage(message, kind, note, replied);
      const sent = await reply(sentText(kind, !!replied));
      if (!sent) return;
      followFiling(id, () => sent.edit({ content: addedText(!!replied), allowedMentions: { parse: [] } }));
      return sent;
    } catch (error) {
      return reply(errorMessage(error));
    }
  },
};

/**
 * "@Otto we should add …", "@Otto it would be nice if …": clearly a suggestion, in plain words.
 * Otto asks before sending it (offerFeedback). Less clear ones ("can you add …") get an answer
 * first; see help's fallback.
 */
const suggestionMention: MentionCommand = {
  name: "suggestion",
  pattern: SUGGESTION_PATTERN,
  handle: (message, match) => offerFeedback(message, match.input, guessKind(match.input)),
};

/**
 * Feedback for Otto's developer: /feedback, Apps → Send as feedback to Otto,
 * "@Otto bug: …", and suggestions in plain words ("@Otto we should add …"),
 * which Otto asks about first. Filed in Linear.
 */
export const feedback: Feature = {
  name: "feedback",
  commands: [feedbackCommand],
  messageMenus: [sendAsFeedback],
  // Keywords first: "@Otto idea: we should add …" files right away.
  mentions: [feedbackMention, suggestionMention],
};
