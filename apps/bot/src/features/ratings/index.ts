import { Events } from "discord.js";
import { handleRatingButton } from "../../core/ratings";
import { on, type Feature } from "../../core/types";

const pressed = on(Events.InteractionCreate, async (interaction) => {
  if (!interaction.isButton() || !interaction.inCachedGuild()) return;
  await handleRatingButton(interaction);
});

/** The 👍 Useful and 👎 Not useful buttons under Otto's AI replies, and their Undo. */
export const ratings: Feature = {
  name: "ratings",
  events: [pressed],
};
