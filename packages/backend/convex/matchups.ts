/** Setting up matchups (see lib/matchups.ts). Reading their boards is in leaderboards.ts. */
import { v } from "convex/values";
import type { Doc, Id } from "./_generated/dataModel";
import type { QueryCtx } from "./_generated/server";
import { audit } from "./lib/audit";
import { botQuery, fail, managerMutation, managerQuery } from "./lib/functions";
import {
  matchupsFor,
  matchupStandings,
  MAX_MATCHUPS,
  MAX_SECOND_WEIGHT,
  shownMatchups,
  withTrackers,
} from "./lib/matchups";
import { checkDescription, checkEmoji, checkName, keyFor, requireTracker, takenKeys } from "./trackers";
import { boardMatchup, withProfiles } from "./leaderboards";

const matchupFields = {
  name: v.string(),
  description: v.optional(v.string()),
  /** The icon beside its name. It isn't counted. */
  emoji: v.string(),
  firstTrackerId: v.id("trackers"),
  secondTrackerId: v.id("trackers"),
  /** How many of the first tracker's points one of the second's is worth. */
  secondWeight: v.number(),
};

async function requireMatchup(ctx: QueryCtx, guildId: string, matchupId: Id<"matchups">) {
  const matchup = await ctx.db.get(matchupId);
  if (!matchup || matchup.guildId !== guildId) fail("NOT_FOUND", "That matchup doesn't exist anymore.");
  return matchup;
}

type Sides = Pick<Doc<"matchups">, "firstTrackerId" | "secondTrackerId" | "secondWeight">;

async function checkSides(ctx: QueryCtx, guildId: string, sides: Sides) {
  const { firstTrackerId, secondTrackerId, secondWeight } = sides;
  if (firstTrackerId === secondTrackerId) fail("INVALID", "Pick two different trackers.");
  if (!Number.isInteger(secondWeight) || secondWeight < 1 || secondWeight > MAX_SECOND_WEIGHT) {
    fail("INVALID", `Worth has to be a whole number from 1 to ${MAX_SECOND_WEIGHT}.`);
  }
  const [first, second] = await Promise.all([
    requireTracker(ctx, guildId, firstTrackerId),
    requireTracker(ctx, guildId, secondTrackerId),
  ]);
  return { first, second };
}

function describeSides(first: Doc<"trackers">, second: Doc<"trackers">, secondWeight: number) {
  const worth = secondWeight === 1 ? "" : `, each ${second.name} worth ${secondWeight}`;
  return `${first.name} vs ${second.name}${worth}`;
}

export const list = managerQuery({
  args: {},
  handler: async (ctx, { guildId }) => {
    const all = await Promise.all((await matchupsFor(ctx, guildId)).map((m) => withTrackers(ctx, m)));
    return all
      .filter((m) => m !== null)
      .map((m) => ({
        ...boardMatchup(m),
        _id: m.matchup._id,
        firstTrackerId: m.first._id,
        secondTrackerId: m.second._id,
        enabled: m.matchup.enabled,
        /** Trackers that are off. The matchup isn't shown to anyone until they're back on. */
        waitingFor: [m.first, m.second].filter((t) => !t.enabled).map((t) => t.name),
      }));
  },
});

/** For the bot: every active server's matchups. Not part of `trackers.liveForBot`, so a problem here can't stop trackers. */
export const liveForBot = botQuery({
  args: {},
  handler: async (ctx) => {
    const guilds = (await ctx.db.query("guilds").collect()).filter((g) => g.active);
    return await Promise.all(
      guilds.map(async ({ guildId }) => ({
        guildId,
        matchups: (await shownMatchups(ctx, guildId)).map(({ matchup }) => ({
          key: matchup.key,
          name: matchup.name,
          emojiDisplay: matchup.emojiDisplay,
        })),
      })),
    );
  },
});

/** The all-time board two trackers would make, for the dialog, before anything is saved. */
export const preview = managerQuery({
  args: {
    firstTrackerId: v.id("trackers"),
    secondTrackerId: v.id("trackers"),
    secondWeight: v.number(),
  },
  handler: async (ctx, { guildId, firstTrackerId, secondTrackerId, secondWeight }) => {
    const sides = { firstTrackerId, secondTrackerId, secondWeight };
    await checkSides(ctx, guildId, sides);
    const trackers = { first: firstTrackerId, second: secondTrackerId, secondWeight };
    return await withProfiles(ctx, await matchupStandings(ctx, trackers, "all", "all", 3));
  },
});

export const create = managerMutation({
  args: matchupFields,
  handler: async (ctx, { guildId, ...args }) => {
    const name = checkName(args.name);
    if ((await matchupsFor(ctx, guildId)).length >= MAX_MATCHUPS) {
      fail("LIMIT", `A server can have up to ${MAX_MATCHUPS} matchups.`);
    }
    const { first, second } = await checkSides(ctx, guildId, args);
    const icon = checkEmoji(args.emoji);
    const key = keyFor(name, await takenKeys(ctx, guildId), "matchup");
    const matchupId = await ctx.db.insert("matchups", {
      guildId,
      key,
      name,
      description: checkDescription(args.description ?? ""),
      ...icon,
      firstTrackerId: args.firstTrackerId,
      secondTrackerId: args.secondTrackerId,
      secondWeight: args.secondWeight,
      enabled: true,
      createdAt: Date.now(),
    });
    await audit(
      ctx,
      guildId,
      ctx.actor,
      "matchup.create",
      `${icon.emojiDisplay} ${name} (${describeSides(first, second, args.secondWeight)})`,
    );
    return { matchupId, key };
  },
});

export const update = managerMutation({
  args: {
    matchupId: v.id("matchups"),
    name: v.optional(matchupFields.name),
    /** An empty string removes it. */
    description: matchupFields.description,
    emoji: v.optional(matchupFields.emoji),
    firstTrackerId: v.optional(matchupFields.firstTrackerId),
    secondTrackerId: v.optional(matchupFields.secondTrackerId),
    secondWeight: v.optional(matchupFields.secondWeight),
    enabled: v.optional(v.boolean()),
  },
  handler: async (ctx, { guildId, matchupId, ...changes }) => {
    const matchup = await requireMatchup(ctx, guildId, matchupId);
    const patch: Partial<Doc<"matchups">> = {};
    const notes: string[] = [];

    const name = changes.name === undefined ? matchup.name : checkName(changes.name);
    if (name !== matchup.name) {
      patch.name = name;
      patch.key = keyFor(name, await takenKeys(ctx, guildId, matchupId), "matchup");
      notes.push(`name → ${name}`);
    }
    if (changes.description !== undefined) {
      const description = checkDescription(changes.description);
      if (description !== matchup.description) {
        patch.description = description;
        notes.push(description ? "description updated" : "description removed");
      }
    }
    if (changes.emoji !== undefined) {
      const icon = checkEmoji(changes.emoji);
      if (icon.emojiDisplay !== matchup.emojiDisplay) {
        Object.assign(patch, { emojiImageUrl: undefined, ...icon });
        notes.push(`icon → ${icon.emojiDisplay}`);
      }
    }
    const sides: Sides = {
      firstTrackerId: changes.firstTrackerId ?? matchup.firstTrackerId,
      secondTrackerId: changes.secondTrackerId ?? matchup.secondTrackerId,
      secondWeight: changes.secondWeight ?? matchup.secondWeight,
    };
    const sidesChanged =
      sides.firstTrackerId !== matchup.firstTrackerId ||
      sides.secondTrackerId !== matchup.secondTrackerId ||
      sides.secondWeight !== matchup.secondWeight;
    if (sidesChanged) {
      const { first, second } = await checkSides(ctx, guildId, sides);
      Object.assign(patch, sides);
      notes.push(describeSides(first, second, sides.secondWeight));
    }
    if (changes.enabled !== undefined && changes.enabled !== matchup.enabled) {
      patch.enabled = changes.enabled;
      notes.push(changes.enabled ? "turned on" : "turned off");
    }

    if (notes.length === 0) return;
    await ctx.db.patch(matchupId, patch);
    await audit(ctx, guildId, ctx.actor, "matchup.update", `${matchup.name}: ${notes.join(", ")}`);
  },
});

export const remove = managerMutation({
  args: { matchupId: v.id("matchups") },
  handler: async (ctx, { guildId, matchupId }) => {
    const matchup = await requireMatchup(ctx, guildId, matchupId);
    await ctx.db.delete(matchupId);
    await audit(ctx, guildId, ctx.actor, "matchup.delete", `${matchup.emojiDisplay} ${matchup.name}`);
  },
});
