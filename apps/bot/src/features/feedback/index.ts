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
import type { Feature, MessageMenuCommand, SlashCommand } from "../../core/types";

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
    ? `${NOTICE} The message's text and its author's name are included too.`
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
    await convex().mutation(api.feedback.submitFromBot, {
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
    });
    await submitted.reply({ content: THANKS, flags: MessageFlags.Ephemeral });
  } catch (error) {
    await submitted.reply({ content: errorMessage(error), flags: MessageFlags.Ephemeral });
  }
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

/** Feedback for Otto's developer: /feedback and Apps → Send as feedback to Otto. Filed in Linear. */
export const feedback: Feature = {
  name: "feedback",
  commands: [feedbackCommand],
  messageMenus: [sendAsFeedback],
};
