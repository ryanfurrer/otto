/**
 * Reminders: /remind, "@Otto remind me …" and Apps → Remind me about this.
 * Each reminder is one scheduled function that posts at its time. A row only
 * lives while the reminder is waiting: it's deleted once it's sent or cancelled,
 * so nobody's reminder text is kept afterwards.
 */
import { v } from "convex/values";
import { internal } from "./_generated/api";
import { internalAction, internalMutation, internalQuery } from "./_generated/server";
import { DiscordApiError, postMessage, type DiscordMessage } from "./lib/discord";
import { sendDm } from "./notify";
import { isOwner, limit } from "./lib/limits";
import { countUse } from "./lib/usage";
import { botMutation, botQuery, fail, getGuild } from "./lib/functions";
import { parseReminder, REMINDER_MAX_MS, REMINDER_MIN_MS } from "./lib/reminderTime";
import { DEFAULT_TIMEZONE } from "./guilds";

export const REMINDER_LIMITS = {
  // Waiting reminders per person is remindersPerPerson in lib/limits.ts.
  whatMax: 500,
};

const vDeliver = v.union(v.literal("dm"), v.literal("channel"));

const RETRY_MS = 5 * 60 * 1000;

function describeLimits() {
  return `Reminders can be set from 1 minute to 1 year ahead.`;
}

/**
 * Set a reminder. Pass `text` ("in 2 hours to stretch") or `when` and `what`
 * separately. Clock times use the person's own timezone if they set one on the
 * dashboard, otherwise the server's.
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
    deliver: vDeliver,
  },
  handler: async (ctx, args) => {
    const guild = await getGuild(ctx, args.guildId);
    const user = await ctx.db
      .query("users")
      .withIndex("by_discordId", (q) => q.eq("discordId", args.userId))
      .unique();
    const timeZone = user?.timezone ?? guild?.timezone ?? DEFAULT_TIMEZONE;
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
      deliver: args.deliver,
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
      deliver: args.deliver,
      /** Set when a clock time was read in a timezone, to show it. */
      timeZone: parsed.usedClock ? timeZone : undefined,
    };
  },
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
    return { reminder, guildName: guild?.name };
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
    const tryChannel = () => postMessage(reminder.channelId, inChannel);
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
