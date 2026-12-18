import {
  ActionRowBuilder,
  ButtonBuilder,
  ButtonStyle,
  ComponentType,
  MessageFlags,
  type Message,
} from "discord.js";
import { errorMessage } from "../../core/convex";
import { IDEA_VS_IMPROVEMENT } from "./intent";
import { followFiling } from "./follow";
import { addedText, sendFromMessage, sentText } from "./send";

/** How long the buttons work. After that the offer says it wasn't sent. */
const OFFER_TIME = 10 * 60 * 1000;

/**
 * "Want me to send this to the people who make Otto?" with Send as an idea,
 * Send as an improvement and No thanks. For suggestions written in plain words
 * ("we should add …"): Otto never sends those without asking, since they go
 * outside the server. `guess` is the button shown first.
 * Only the person who wrote it can answer. No thanks deletes the offer.
 */
export async function offerFeedback(message: Message<true>, text: string, guess: "idea" | "improvement") {
  const button = (kind: "idea" | "improvement") =>
    new ButtonBuilder()
      .setCustomId(kind)
      .setLabel(kind === "idea" ? "Send as an idea" : "Send as an improvement")
      .setStyle(kind === guess ? ButtonStyle.Primary : ButtonStyle.Secondary);
  const row = new ActionRowBuilder<ButtonBuilder>().addComponents(
    button(guess),
    button(guess === "idea" ? "improvement" : "idea"),
    new ButtonBuilder().setCustomId("no").setLabel("No thanks").setStyle(ButtonStyle.Secondary),
  );
  const offer = await message.reply({
    content: [
      "Sounds like a suggestion for Otto. Want me to send it to the people who make Otto?",
      `-# ${IDEA_VS_IMPROVEMENT} It goes with your Discord name and this server's name.`,
    ].join("\n"),
    components: [row],
    allowedMentions: { parse: [], repliedUser: false },
  });

  const collector = offer.createMessageComponentCollector({ componentType: ComponentType.Button, time: OFFER_TIME });
  collector.on("collect", async (click) => {
    try {
      if (click.user.id !== message.author.id) {
        await click.reply({ content: "Only the person who wrote it can send it.", flags: MessageFlags.Ephemeral });
        return;
      }
      collector.stop("answered");
      if (click.customId === "no") {
        await click.deferUpdate();
        await offer.delete().catch(() => {});
        return;
      }
      const kind = click.customId === "improvement" ? "improvement" : "idea";
      try {
        const id = await sendFromMessage(message, kind, text);
        await click.update({ content: sentText(kind, false), components: [] });
        followFiling(id, () => offer.edit({ content: addedText(false), components: [], allowedMentions: { parse: [] } }));
      } catch (error) {
        await click.update({ content: errorMessage(error), components: [] });
      }
    } catch (error) {
      console.warn("Answering a feedback offer failed", error);
    }
  });
  collector.on("end", (_clicks, reason) => {
    if (reason === "answered") return;
    offer
      .edit({ content: "-# Not sent to the people who make Otto.", components: [] })
      .catch(() => {});
  });
}
