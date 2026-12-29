import { v } from "convex/values";
import { internal } from "./_generated/api";
import { internalMutation } from "./_generated/server";

export const LEGACY_RESCIND_TEMPLATE = "{reactor} has rescinded one {emoji} {name} from {target}.";

const PAGE = 100;

export const run = internalMutation({
  args: {
    dryRun: v.optional(v.boolean()),
    numItems: v.optional(v.number()),
    cursor: v.optional(v.union(v.string(), v.null())),
    seen: v.optional(v.number()),
    changed: v.optional(v.number()),
  },
  returns: v.object({ seen: v.number(), changed: v.number(), isDone: v.boolean() }),
  handler: async (ctx, args) => {
    const page = await ctx.db
      .query("trackers")
      .paginate({ cursor: args.cursor ?? null, numItems: args.numItems ?? PAGE });
    let changed = args.changed ?? 0;
    for (const tracker of page.page) {
      if (tracker.announce?.rescindTemplate !== LEGACY_RESCIND_TEMPLATE) continue;
      changed++;
      if (args.dryRun) continue;
      const announce = { ...tracker.announce };
      delete announce.rescindTemplate;
      await ctx.db.patch(tracker._id, { announce });
    }
    const seen = (args.seen ?? 0) + page.page.length;
    if (page.isDone) {
      console.log(`rescindWording ${args.dryRun ? "dry run" : "done"}: ${changed} of ${seen} trackers`);
    } else {
      await ctx.scheduler.runAfter(0, internal.rescindWording.run, {
        dryRun: args.dryRun,
        numItems: args.numItems,
        cursor: page.continueCursor,
        seen,
        changed,
      });
    }
    return { seen, changed, isDone: page.isDone };
  },
});
