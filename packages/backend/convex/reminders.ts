/**
 * Reminders: /remind, "@Otto remind me …" and Apps → Remind me about this.
 * Each reminder is one scheduled function that posts at its time. A row only
 * lives while the reminder is waiting: it's deleted once it's sent or cancelled,
 * so nobody's reminder text is kept afterwards.
 */
import { v } from "convex/values";
import { internal } from "./_generated/api";
import { internalAction, internalMutation, internalQuery, type MutationCtx, type QueryCtx } from "./_generated/server";
import { DiscordApiError, discordRequest, postMessage, type DiscordMessage } from "./lib/discord";
import { failingChannels, notePostFailure, notePostSuccess } from "./lib/postFailures";
import { sendDm } from "./notify";
import { isOwner, limit } from "./lib/limits";
import { countUse } from "./lib/usage";
import { botMutation, botQuery, fail, getGuild } from "./lib/functions";
import { parseReminder, REMINDER_MAX_MS, REMINDER_MIN_MS } from "./lib/reminderTime";
import { DEFAULT_TIMEZONE } from "./guilds";
import { vReminderConfirm, vReminderDeliver } from "./schema";

export const REMINDER_LIMITS = {
  // Waiting reminders per person is remindersPerPerson in lib/limits.ts.
  whatMax: 500,
};

const RETRY_MS = 5 * 60 * 1000;
/** How long a private reminder can still be opened after it goes off. Then the ping goes too. */
export const HELD_MS = 3 * 24 * 60 * 60 * 1000;

// ------------------------------------------------------------ settings

export type ReminderPrefs = { deliver: "dm" | "channel"; confirm: "me" | "everyone"; private: boolean };

/**
 * Someone's reminder settings. Saved ones (dashboard or /remind settings) win,
 * then the ones their account had before reminderPrefs existed, then the defaults.
 */
export async function reminderPrefsFor(ctx: { db: QueryCtx["db"] }, userId: string): Promise<ReminderPrefs> {
  const saved = await ctx.db
    .query("reminderPrefs")
    .withIndex("by_user", (q) => q.eq("userId", userId))
    .unique();
  const user = saved
    ? null
    : await ctx.db
        .query("users")
        .withIndex("by_discordId", (q) => q.eq("discordId", userId))
        .unique();
  return {
    deliver: saved?.deliver ?? user?.reminderDeliver ?? "dm",
    confirm: saved?.confirm ?? "me",
    private: saved?.private ?? user?.privateReminders ?? false,
  };
}

/**
 * Whether a reminder hides its note when it goes off in a channel. Never when
 * Otto's reply was for everyone, since the channel already saw the note then.
 * DMs always include the note, whatever this says.
 */
export function hidesNote(hide: boolean, confirm: "me" | "everyone" | undefined) {
  return hide && confirm !== "everyone";
}

/** Change some of someone's reminder settings. Returns all of them. */
export async function saveReminderPrefs(
  ctx: { db: MutationCtx["db"] },
  userId: string,
  changes: Partial<ReminderPrefs>,
): Promise<ReminderPrefs> {
  const next = { ...(await reminderPrefsFor(ctx, userId)), ...changes };
  const saved = await ctx.db
    .query("reminderPrefs")
    .withIndex("by_user", (q) => q.eq("userId", userId))
    .unique();
  if (saved) await ctx.db.patch(saved._id, next);
  else await ctx.db.insert("reminderPrefs", { userId, ...next });
  return next;
}

function describeLimits() {
  return `Reminders can be set from 1 minute to 1 year ahead.`;
}

/**
 * Set a reminder. Pass `text` ("in 2 hours to stretch") or `when` and `what`
 * separately. Clock times use the person's own timezone if they set one on the
 * dashboard, otherwise the server's. Without `deliver`, it goes where they
 * chose on the dashboard, or by DM.
 */
export const create = botMutation({
  args: {
    guildId: v.string(),
    channelId: v.string(),
    userId: v.string(),
    text: v.optional(v.string()),
    when: v.optional(v.string()),
    what: v.optional(v.string()),
    /** A message to link back to, e.g. the one they replied to. */
    linkUrl: v.optional(v.string()),
    deliver: v.optional(vReminderDeliver),
    /** Who sees Otto's reply. Missing = their setting. */
    confirm: v.optional(vReminderConfirm),
  },
  handler: async (ctx, args) => {
    const guild = await getGuild(ctx, args.guildId);
    const user = await ctx.db
      .query("users")
      .withIndex("by_discordId", (q) => q.eq("discordId", args.userId))
      .unique();
    const prefs = await reminderPrefsFor(ctx, args.userId);
    const timeZone = user?.timezone ?? guild?.timezone ?? DEFAULT_TIMEZONE;
    const deliver = args.deliver ?? prefs.deliver;
    const confirm = args.confirm ?? prefs.confirm;
    const now = Date.now();

    const input = args.text ?? args.when ?? "";
    const parsed = parseReminder(input, timeZone, now);
    if (!parsed) {
      fail("INVALID", `I couldn't tell when to remind you. Try something like "in 2 hours", "tomorrow at 9am" or "friday 5pm".`);
    }
    const what = (args.what ?? parsed.what).trim().replace(/\s+/g, " ");
    if (what.length > REMINDER_LIMITS.whatMax) {
      fail("INVALID", `Keep reminders under ${REMINDER_LIMITS.whatMax} characters.`);
    }
    if (parsed.dueAt < now + REMINDER_MIN_MS - 5000 || parsed.dueAt > now + REMINDER_MAX_MS) {
      fail("INVALID", describeLimits());
    }

    if (!isOwner(args.userId)) {
      const perPerson = await limit(ctx, "remindersPerPerson");
      const waiting = await ctx.db
        .query("reminders")
        .withIndex("by_user", (q) => q.eq("userId", args.userId))
        .take(perPerson);
      if (waiting.length >= perPerson) {
        fail("LIMIT", `You have ${perPerson} reminders waiting. Cancel one with /remind cancel first.`);
      }
    }

    const id = await ctx.db.insert("reminders", {
      guildId: args.guildId,
      channelId: args.channelId,
      userId: args.userId,
      what,
      linkUrl: args.linkUrl,
      deliver,
      confirm,
      dueAt: parsed.dueAt,
      createdAt: now,
    });
    const scheduledId = await ctx.scheduler.runAt(parsed.dueAt, internal.reminders.deliver, { id });
    await countUse(ctx, "reminder");
    await ctx.db.patch(id, { scheduledId });
    return {
      id,
      dueAt: parsed.dueAt,
      what,
      deliver,
      /** Whether the bot should post its reply for everyone, or just for them. */
      confirm,
      /** Set when a clock time was read in a timezone, to show it. */
      timeZone: parsed.usedClock ? timeZone : undefined,
    };
  },
});

/** Someone's reminder settings, for the bot's forms and /remind settings. */
export const preferences = botQuery({
  args: { userId: v.string() },
  handler: async (ctx, { userId }) => reminderPrefsFor(ctx, userId),
});

/** /remind settings, for people who don't use the dashboard. */
export const updatePreferences = botMutation({
  args: {
    userId: v.string(),
    deliver: v.optional(vReminderDeliver),
    confirm: v.optional(vReminderConfirm),
    private: v.optional(v.boolean()),
  },
  handler: async (ctx, { userId, ...changes }) =>
    saveReminderPrefs(
      ctx,
      userId,
      Object.fromEntries(Object.entries(changes).filter(([, value]) => value !== undefined)),
    ),
});

/** Someone's waiting reminders, soonest first. */
export const listMine = botQuery({
  args: { userId: v.string() },
  handler: async (ctx, { userId }) => {
    const rows = await ctx.db
      .query("reminders")
      .withIndex("by_user", (q) => q.eq("userId", userId))
      .take(100);
    return rows.map((r) => ({
      id: r._id,
      guildId: r.guildId,
      channelId: r.channelId,
      what: r.what,
      dueAt: r.dueAt,
      deliver: r.deliver,
    }));
  },
});

export const cancel = botMutation({
  args: { userId: v.string(), id: v.string() },
  handler: async (ctx, { userId, id }) => {
    const reminderId = ctx.db.normalizeId("reminders", id);
    const reminder = reminderId ? await ctx.db.get(reminderId) : null;
    if (!reminder || reminder.userId !== userId) fail("NOT_FOUND", "That reminder isn't waiting anymore.");
    if (reminder.scheduledId) await ctx.scheduler.cancel(reminder.scheduledId);
    await ctx.db.delete(reminder._id);
    return { what: reminder.what, dueAt: reminder.dueAt };
  },
});

// ------------------------------------------------------------ sending

export const get = internalQuery({
  args: { id: v.id("reminders") },
  handler: async (ctx, { id }) => {
    const reminder = await ctx.db.get(id);
    if (!reminder) return null;
    const guild = await getGuild(ctx, reminder.guildId);
    const prefs = await reminderPrefsFor(ctx, reminder.userId);
    return {
      reminder,
      guildName: guild?.name,
      private: hidesNote(prefs.private, reminder.confirm),
      failing: await failingChannels(ctx, reminder.guildId, "reminders"),
    };
  },
});

export const finish = internalMutation({
  args: { id: v.id("reminders"), retry: v.optional(v.boolean()) },
  handler: async (ctx, { id, retry }) => {
    const reminder = await ctx.db.get(id);
    if (!reminder) return;
    if (retry && !reminder.retried) {
      // Discord had a hiccup: one more try in a few minutes.
      const scheduledId = await ctx.scheduler.runAfter(RETRY_MS, internal.reminders.deliver, { id });
      await ctx.db.patch(id, { retried: true, scheduledId });
      return;
    }
    await ctx.db.delete(id);
  },
});

// ------------------------------------------------------------ private reminders

/** Keep a private reminder for its Show button, for 3 days. */
export const hold = internalMutation({
  args: { userId: v.string(), what: v.string(), linkUrl: v.optional(v.string()), setAt: v.number() },
  handler: async (ctx, args) => {
    const expiresAt = Date.now() + HELD_MS;
    const id = await ctx.db.insert("heldReminders", { ...args, expiresAt });
    await ctx.scheduler.runAt(expiresAt, internal.reminders.expireHeld, { id });
    return id;
  },
});

/** Remember the ping, so it can be deleted when the reminder expires. */
export const pinged = internalMutation({
  args: { id: v.id("heldReminders"), channelId: v.string(), messageId: v.string() },
  handler: async (ctx, { id, ...ping }) => {
    if (await ctx.db.get(id)) await ctx.db.patch(id, ping);
  },
});

export const dropHeld = internalMutation({
  args: { id: v.id("heldReminders") },
  handler: async (ctx, { id }) => {
    const held = await ctx.db.get(id);
    if (held) await ctx.db.delete(id);
    return held;
  },
});

/** 3 days on: forget the note and take the ping out of the channel. */
export const expireHeld = internalAction({
  args: { id: v.id("heldReminders") },
  handler: async (ctx, { id }) => {
    const held = await ctx.runMutation(internal.reminders.dropHeld, { id });
    if (!held?.channelId || !held.messageId) return;
    await discordRequest(`/channels/${held.channelId}/messages/${held.messageId}`, { method: "DELETE" }).catch(
      (error) => {
        // Already deleted, or Otto lost access to the channel: nothing to clean up.
        if (!(error instanceof DiscordApiError) || (error.status !== 403 && error.status !== 404)) throw error;
      },
    );
  },
});

/** The Show button on a private reminder. Only the person it's for can open it. */
export const showHeld = botQuery({
  args: { userId: v.string(), id: v.string() },
  handler: async (ctx, { userId, id }) => {
    const heldId = ctx.db.normalizeId("heldReminders", id);
    const held = heldId ? await ctx.db.get(heldId) : null;
    if (!held) fail("NOT_FOUND", "This reminder is more than 3 days old, so it's gone.");
    if (held.userId !== userId) fail("FORBIDDEN", "This reminder isn't yours, so only the person it's for can open it.");
    return { what: held.what, linkUrl: held.linkUrl, setAt: held.setAt };
  },
});

function linkRow(url: string | undefined) {
  if (!url) return [];
  return [{ type: 1, components: [{ type: 2, style: 5, label: "Go to message", url }] }];
}

/** Posts the reminder: by DM, or in the channel it was set in. Falls back to the other one. */
export const deliver = internalAction({
  args: { id: v.id("reminders") },
  handler: async (ctx, { id }) => {
    const found = await ctx.runQuery(internal.reminders.get, { id });
    if (!found) return;
    const { reminder, guildName } = found;
    const what = reminder.what || "You asked me to remind you.";
    const setWhen = `<t:${Math.floor(reminder.createdAt / 1000)}:R>`;
    // A DM doesn't say which server it came from, so name it there.
    const setHere = `-# You set this ${setWhen}.`;
    const setElsewhere = `-# You set this ${setWhen} in <#${reminder.channelId}>${guildName ? ` (${guildName})` : ""}.`;

    const inChannel: DiscordMessage = {
      content: `⏰ <@${reminder.userId}> ${what}\n${setHere}`,
      components: linkRow(reminder.linkUrl),
      allowed_mentions: { users: [reminder.userId] },
    };
    const byDm: DiscordMessage = {
      content: `⏰ ${what}\n${setElsewhere}`,
      components: linkRow(reminder.linkUrl),
      allowed_mentions: { parse: [] },
    };

    // Closed DMs are remembered for a day (see notify.ts), so this may skip straight to the channel.
    const tryDm = async () => {
      if (!(await sendDm(ctx, reminder.userId, byDm))) throw new DiscordApiError(403, "DMs closed", "dm");
    };
    // Private: the channel only sees a ping, and the Show button tells them alone.
    const tryChannelPrivately = async () => {
      const heldId = await ctx.runMutation(internal.reminders.hold, {
        userId: reminder.userId,
        what,
        linkUrl: reminder.linkUrl,
        setAt: reminder.createdAt,
      });
      try {
        const ping = await postMessage(reminder.channelId, {
          content: `⏰ <@${reminder.userId}> You have a reminder.\n-# You set this ${setWhen}. Only you can open it, for 3 days.`,
          components: [
            { type: 1, components: [{ type: 2, style: 2, label: "Show reminder", custom_id: `reminder:show:${heldId}` }] },
          ],
          allowed_mentions: { users: [reminder.userId] },
        });
        await ctx.runMutation(internal.reminders.pinged, {
          id: heldId,
          channelId: reminder.channelId,
          messageId: ping.id,
        });
      } catch (error) {
        await ctx.runMutation(internal.reminders.dropHeld, { id: heldId });
        throw error;
      }
    };
    const postInChannel = found.private ? tryChannelPrivately : () => postMessage(reminder.channelId, inChannel);
    // Tell managers when the channel refuses, even though the DM may still get through.
    const target = { guildId: reminder.guildId, feature: "reminders" as const, channelId: reminder.channelId };
    const tryChannel = async () => {
      try {
        await postInChannel();
      } catch (error) {
        await notePostFailure(ctx, target, error);
        throw error;
      }
      await notePostSuccess(ctx, target, found.failing);
    };
    const attempts = reminder.deliver === "dm" ? [tryDm, tryChannel] : [tryChannel, tryDm];

    let sent = false;
    let unexpected = false;
    for (const attempt of attempts) {
      try {
        await attempt();
        sent = true;
        break;
      } catch (error) {
        // 403/404: DMs closed, or Otto can't post in that channel anymore. Try the other way.
        if (!(error instanceof DiscordApiError) || (error.status !== 403 && error.status !== 404)) {
          console.error(`Reminder ${id} failed to post`, error);
          unexpected = true;
        }
      }
    }
    if (!sent && !unexpected) console.warn(`Couldn't deliver reminder ${id} by DM or in the channel.`);
    await ctx.runMutation(internal.reminders.finish, { id, retry: !sent && unexpected });
  },
});
