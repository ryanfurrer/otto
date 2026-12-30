/**
 * Telling someone something: one shared way for Otto to reach a person.
 *
 * Otto tries a DM first. Discord gives no way to check whether someone's DMs
 * are open, so when one fails Otto remembers that for a day and goes straight
 * to the channel. In the channel it mentions them, and the note deletes itself
 * after about a minute (`deleteAfterMs`) so it doesn't clutter the chat.
 */
import { v } from "convex/values";
import { internal } from "./_generated/api";
import { internalMutation, internalQuery, type ActionCtx } from "./_generated/server";
import { internalAction, reportError } from "./lib/reportError";
import { optionalEnv } from "./lib/env";
import { DiscordApiError, discordRequest, postMessage, type DiscordMessage } from "./lib/discord";

const DAY_MS = 24 * 60 * 60 * 1000;
/** How long a channel note stays before it deletes itself. */
export const CHANNEL_NOTE_MS = 60 * 1000;

export const dmsClosed = internalQuery({
  args: { userId: v.string() },
  handler: async (ctx, { userId }) => {
    const row = await ctx.db
      .query("closedDms")
      .withIndex("by_user", (q) => q.eq("userId", userId))
      .unique();
    return row !== null && row.until > Date.now();
  },
});

export const rememberDms = internalMutation({
  args: { userId: v.string(), closed: v.boolean() },
  handler: async (ctx, { userId, closed }) => {
    const row = await ctx.db
      .query("closedDms")
      .withIndex("by_user", (q) => q.eq("userId", userId))
      .unique();
    if (!closed) {
      if (row) await ctx.db.delete(row._id);
      return;
    }
    const until = Date.now() + DAY_MS;
    if (row) await ctx.db.patch(row._id, { until });
    else await ctx.db.insert("closedDms", { userId, until });
  },
});

/** Discord's answer when someone's DMs are closed to Otto: "Cannot send messages to this user". */
function isClosedDm(error: unknown) {
  return error instanceof DiscordApiError && error.status === 403;
}

/**
 * Send a DM unless their DMs are known to be closed. Returns false (and
 * remembers it) when Discord refuses; other errors are thrown.
 */
export async function sendDm(ctx: ActionCtx, userId: string, message: DiscordMessage): Promise<boolean> {
  if (await ctx.runQuery(internal.notify.dmsClosed, { userId })) return false;
  try {
    const dm = await discordRequest<{ id: string }>("/users/@me/channels", {
      method: "POST",
      body: { recipient_id: userId },
    });
    await postMessage(dm.id, message);
    return true;
  } catch (error) {
    if (!isClosedDm(error)) throw error;
    await ctx.runMutation(internal.notify.rememberDms, { userId, closed: true });
    return false;
  }
}

/**
 * DM Otto's owner about something on the staff pages, with a link to `page`.
 * Never throws: if it can't be sent it's only logged, with `about` saying what was missed.
 */
export async function dmOwner(
  ctx: ActionCtx,
  message: { about: string; lines: string[]; link: { label: string; page: string } },
) {
  const owner = optionalEnv("OTTO_OWNER_DISCORD_ID");
  if (!owner) {
    console.warn(`Couldn't DM the owner about ${message.about}: OTTO_OWNER_DISCORD_ID isn't set`);
    return;
  }
  const site = optionalEnv("SITE_URL")?.replace(/\/$/, "");
  const lines = site ? [...message.lines, `[${message.link.label}](<${site}${message.link.page}>)`] : message.lines;
  try {
    const sent = await sendDm(ctx, owner, { content: lines.join("\n"), allowed_mentions: { parse: [] } });
    if (!sent) console.warn(`Couldn't DM the owner about ${message.about}: their DMs are closed to Otto`);
  } catch (error) {
    await reportError("Couldn't DM the owner", error, { about: message.about });
  }
}

/**
 * Tell one person something: by DM, or in `channelId` with a mention if their
 * DMs are closed. `inChannel` is the channel version (it gets the mention in
 * front); it defaults to the DM text.
 */
export const tell = internalAction({
  args: {
    userId: v.string(),
    channelId: v.string(),
    content: v.string(),
    inChannel: v.optional(v.string()),
    /** Delete the channel note after this long. Missing = CHANNEL_NOTE_MS. 0 = keep it. */
    deleteAfterMs: v.optional(v.number()),
  },
  handler: async (ctx, args): Promise<"dm" | "channel" | "failed"> => {
    const message = { content: args.content, allowed_mentions: { parse: [] } };
    try {
      if (await sendDm(ctx, args.userId, message)) return "dm";
    } catch (error) {
      await reportError("DM failed", error, { userId: args.userId });
    }
    try {
      const posted = await postMessage(args.channelId, {
        content: `<@${args.userId}> ${args.inChannel ?? args.content}`,
        allowed_mentions: { users: [args.userId] },
      });
      const after = args.deleteAfterMs ?? CHANNEL_NOTE_MS;
      if (after > 0) {
        await ctx.scheduler.runAfter(after, internal.notify.deleteMessage, {
          channelId: args.channelId,
          messageId: posted.id,
        });
      }
      return "channel";
    } catch (error) {
      console.warn(`Couldn't tell ${args.userId} by DM or in ${args.channelId}`, error);
      return "failed";
    }
  },
});

export const deleteMessage = internalAction({
  args: { channelId: v.string(), messageId: v.string() },
  handler: async (_ctx, { channelId, messageId }) => {
    await discordRequest(`/channels/${channelId}/messages/${messageId}`, { method: "DELETE" }).catch((error) => {
      // Already gone (someone deleted it) is fine.
      if (!(error instanceof DiscordApiError && error.status === 404)) console.warn("Couldn't delete note", error);
    });
  },
});

/** Clear out closed-DM notes that have run out. */
export const pruneClosedDms = internalMutation({
  args: {},
  handler: async (ctx) => {
    const rows = await ctx.db.query("closedDms").take(500);
    for (const row of rows) if (row.until <= Date.now()) await ctx.db.delete(row._id);
  },
});
