/**
 * Ratings on Otto's AI replies (packages/backend/convex/ratings.ts): the 👍
 * Useful and 👎 Not useful buttons under a reply, and what happens when
 * someone presses one. Replies from before the buttons were rated with
 * reactions, which still count (features/trackers/reactions.ts).
 *
 * Nothing is kept in memory: the buttons sit on the reply they rate, and an
 * Undo button carries that reply's id, so presses work across restarts.
 */
import {
  ActionRowBuilder,
  ButtonBuilder,
  ButtonStyle,
  MessageFlags,
  PermissionFlagsBits,
  type ButtonInteraction,
  type Message,
} from "discord.js";
import {
  parseRatingButton,
  pressReply,
  ratingButtonRow,
  type RatedFeature,
  type Vote,
  undoButtonId,
  voteFor,
  withRatingCounts,
} from "@repo/backend/convex/lib/ratings";
import type { AiEffort } from "@repo/backend/convex/lib/aiCost";
import { withoutAnswerLabel } from "@repo/backend/convex/lib/aiLabel";
import { api, convex, errorMessage, secret } from "./convex";
import { authorName } from "./members";

/**
 * The rating row to post with an AI reply: none when the server turned rating
 * off, or when Convex can't say (the reply matters more than its buttons).
 * Start it alongside the AI call, so it adds no wait.
 */
export async function ratingRows(guildId: string) {
  const on = await convex()
    .query(api.ratings.buttonsOn, { secret: secret(), guildId })
    .catch((error) => {
      console.warn("Couldn't check whether rating is on", error);
      return false;
    });
  return on ? [ratingButtonRow()] : [];
}

/**
 * Count the votes on an AI reply posted with rating buttons, for the staff
 * Ratings page. `effort` is what an AI answer was written with. Fire and
 * forget: a failure never gets in the way of the reply.
 */
export function makeRateable(message: Message, feature: RatedFeature, effort?: AiEffort) {
  if (!message.inGuild()) return;
  convex()
    .mutation(api.ratings.register, {
      secret: secret(),
      messageId: message.id,
      guildId: message.guildId,
      channelId: message.channelId,
      feature,
      buttons: true,
      ...(effort ? { effort } : {}),
    })
    .catch((error) => console.warn(`Couldn't make a ${feature} rateable`, error));
}

/**
 * Someone's new reaction vote replaced their old one, on a reply from before
 * the buttons: take the old reaction off, so each person shows one. Only with
 * Manage Messages in that channel; otherwise it stays and only the latest
 * counts. Taking it off fires a reaction-removed event, which ratings.unvote
 * ignores since that vote was already replaced.
 */
export async function removeReplacedReaction(message: Message<true>, userId: string, replaced: Vote) {
  const me = message.guild.members.me;
  if (!me || !message.channel.permissionsFor(me)?.has(PermissionFlagsBits.ManageMessages)) return;
  const reaction = message.reactions.cache.find(
    (r) => voteFor(r.emoji.id ?? (r.emoji.name ?? "").replace(/️/g, "")) === replaced,
  );
  await reaction?.users.remove(userId);
}

/** A message's rows with the rating buttons showing new counts. */
const recounted = (message: Message, counts: { up: number; down: number }) =>
  withRatingCounts(
    message.components.map((row) => row.toJSON()),
    counts,
  );

const undoRow = (messageId: string, to: Vote | null) =>
  new ActionRowBuilder<ButtonBuilder>().addComponents(
    new ButtonBuilder().setCustomId(undoButtonId(messageId, to)).setLabel("Undo").setStyle(ButtonStyle.Secondary),
  );

/**
 * Someone marked an AI answer Not useful and nothing is kept for it yet:
 * send Convex the answer (the message the buttons are on) and the question
 * (the message Otto replied to), so Otto's developer can see why it missed.
 * Nothing is read until then, and nothing around the question is: not the
 * channel's messages, and not the message the asker replied to. Convex takes
 * out the asker's names (sent only for that) and mentions, and decides whether
 * to keep it (an AI answer, the rating switch on). Never blocks the vote.
 */
async function keepNotUseful(rated: Message) {
  try {
    const asked = await rated.fetchReference().catch(() => undefined);
    const names = asked
      ? [authorName(asked), asked.author.displayName, asked.author.username].filter((name): name is string => !!name)
      : [];
    await convex().mutation(api.keptAnswers.keep, {
      secret: secret(),
      messageId: rated.id,
      question: asked?.content ?? "",
      answer: withoutAnswerLabel(rated.content),
      names,
    });
  } catch (error) {
    console.warn(`Couldn't keep the Not-useful answer ${rated.id}`, error);
  }
}

/**
 * 👍 or 👎 pressed under a reply: count it, show the new counts on the
 * buttons, and tell the person (only them) it counted, with an Undo.
 */
async function vote(interaction: ButtonInteraction<"cached">, vote: Vote) {
  await interaction.deferUpdate();
  const messageId = interaction.message.id;
  const result = await convex().mutation(api.ratings.press, {
    secret: secret(),
    messageId,
    userId: interaction.user.id,
    vote,
  });
  if (result.status === "counted") {
    await interaction.editReply({ components: recounted(interaction.message, result) });
  }
  await interaction.followUp({
    content: pressReply(result),
    components: result.status === "counted" ? [undoRow(messageId, result.previous)] : [],
    flags: MessageFlags.Ephemeral,
  });
  if (result.status === "counted" && result.keep) await keepNotUseful(interaction.message);
}

const undoneText = (vote: Vote | null) =>
  vote === null ? "Undone. You haven't voted on this reply." : `Undone. Your vote is back to ${vote === "up" ? "Useful" : "Not useful"}.`;

/** Undo under the private "Thanks": put the vote back, and the counts on the reply's buttons. */
async function undo(interaction: ButtonInteraction<"cached">, messageId: string, to: Vote | null) {
  await interaction.deferUpdate();
  const result = await convex().mutation(api.ratings.setVote, {
    secret: secret(),
    messageId,
    userId: interaction.user.id,
    vote: to,
  });
  await interaction.editReply({
    content: result.status === "counted" ? undoneText(result.vote) : pressReply(result),
    components: [],
  });
  if (result.status !== "counted") return;
  // The reply is another message, so its buttons are edited directly. If
  // Otto can't see it anymore, its counts catch up on the next press.
  const rated = await interaction.channel?.messages.fetch(messageId).catch(() => undefined);
  await rated?.edit({ components: recounted(rated, result) }).catch((error) => {
    console.warn(`Couldn't update the rating buttons on ${messageId}`, error);
  });
  // Undo can put a Not-useful vote back, so the text may need keeping again.
  if (result.keep && rated) await keepNotUseful(rated);
}

/** Every rating button press, from any reply Otto ever posted with them. */
export async function handleRatingButton(interaction: ButtonInteraction<"cached">) {
  const press = parseRatingButton(interaction.customId);
  if (!press || interaction.user.bot) return;
  try {
    if (press.kind === "vote") await vote(interaction, press.vote);
    else await undo(interaction, press.messageId, press.to);
  } catch (error) {
    const content = errorMessage(error, "A rating button press failed");
    if (interaction.deferred || interaction.replied) {
      await interaction.followUp({ content, flags: MessageFlags.Ephemeral }).catch(() => {});
    } else {
      await interaction.reply({ content, flags: MessageFlags.Ephemeral }).catch(() => {});
    }
  }
}
