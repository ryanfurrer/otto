/** Counting reactions per emoji for emoji stats (see emojiStats.ts). */
import { v } from "convex/values";
import type { Doc } from "../_generated/dataModel";
import type { MutationCtx } from "../_generated/server";
import { customEmojiUrl } from "./discord";
import { bucketsFor } from "./periods";

/** What the bot knows about a reaction's emoji, to show it later. */
export const vEmojiInfo = v.object({
  /** Custom emoji name; unicode emoji leave it out. */
  name: v.optional(v.string()),
  animated: v.optional(v.boolean()),
});

/** Count one reaction toward every bucket it falls in. `emoji` is the match key (see lib/emoji.ts). */
export async function countReaction(
  ctx: MutationCtx,
  guild: Doc<"guilds">,
  emoji: string,
  info: { name?: string; animated?: boolean } | undefined,
) {
  if (!emoji) return;
  for (const { period, bucket } of bucketsFor(Date.now(), guild.timezone, guild.weekStart)) {
    const row = await ctx.db
      .query("emojiTotals")
      .withIndex("by_emoji", (q) =>
        q.eq("guildId", guild.guildId).eq("period", period).eq("bucket", bucket).eq("emoji", emoji),
      )
      .first();
    if (row) await ctx.db.patch(row._id, { count: row.count + 1 });
    else await ctx.db.insert("emojiTotals", { guildId: guild.guildId, period, bucket, emoji, count: 1 });
  }

  // Custom emoji need a name and picture to show; unicode emoji show as themselves.
  const custom = /^\d+$/.test(emoji);
  if (!custom) return;
  const display = `<${info?.animated ? "a" : ""}:${info?.name ?? "emoji"}:${emoji}>`;
  const imageUrl = customEmojiUrl(emoji, info?.animated ?? false);
  const known = await ctx.db
    .query("emojiInfo")
    .withIndex("by_emoji", (q) => q.eq("emoji", emoji))
    .unique();
  if (!known) await ctx.db.insert("emojiInfo", { emoji, display, imageUrl });
  else if (info?.name && (known.display !== display || known.imageUrl !== imageUrl)) {
    await ctx.db.patch(known._id, { display, imageUrl });
  }
}
