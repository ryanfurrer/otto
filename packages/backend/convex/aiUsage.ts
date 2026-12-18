/**
 * What Otto spends on Claude: every call's tokens and cost, monthly totals for
 * the staff Usage page, the model and effort staff picked for each feature,
 * and one DM to the owner when a month's spend passes 70% of the budget.
 */
import { v } from "convex/values";
import { internal } from "./_generated/api";
import { internalAction, internalMutation, internalQuery, type QueryCtx } from "./_generated/server";
import {
  AI_CHOICE_DEFAULTS,
  BUDGET_ALERT_SHARE,
  costOf,
  formatUsd,
  spendMonth,
  vAiFeature,
  type AiChoice,
  type AiChoiceFeature,
} from "./lib/aiCost";
import { optionalEnv } from "./lib/env";
import { sendDm } from "./notify";

const DAY = 24 * 60 * 60 * 1000;

export async function aiSettings(ctx: { db: QueryCtx["db"] }) {
  return await ctx.db.query("aiSettings").first();
}

/** The model and effort a feature uses: staff's pick, else its default. */
export async function aiChoice(ctx: { db: QueryCtx["db"] }, feature: AiChoiceFeature): Promise<AiChoice> {
  const settings = await aiSettings(ctx);
  return settings?.[feature] ?? AI_CHOICE_DEFAULTS[feature];
}

export const choiceFor = internalQuery({
  args: { feature: v.union(v.literal("feedbackWriteUp"), v.literal("aiAnswer")) },
  handler: async (ctx, { feature }): Promise<AiChoice> => await aiChoice(ctx, feature),
});

/** This month's spend so far, in US dollars. */
export async function monthSpend(ctx: { db: QueryCtx["db"] }, month = spendMonth()) {
  const rows = await ctx.db
    .query("aiSpendMonthly")
    .withIndex("by_month_feature_model", (q) => q.eq("month", month))
    .take(200);
  return { rows, total: rows.reduce((sum, r) => sum + r.cost, 0) };
}

/** One Claude call's usage, from the API response. Tells the owner if it takes the month past 70% of the budget. */
export const record = internalMutation({
  args: {
    feature: vAiFeature,
    model: v.string(),
    guildId: v.optional(v.string()),
    inputTokens: v.number(),
    outputTokens: v.number(),
    cacheReadTokens: v.number(),
    cacheWriteTokens: v.number(),
  },
  handler: async (ctx, args): Promise<void> => {
    const at = Date.now();
    const month = spendMonth(at);
    const cost = costOf(args.model, {
      input: args.inputTokens,
      output: args.outputTokens,
      cacheRead: args.cacheReadTokens,
      cacheWrite: args.cacheWriteTokens,
    });
    await ctx.db.insert("aiCalls", { ...args, at, cost });

    const row = await ctx.db
      .query("aiSpendMonthly")
      .withIndex("by_month_feature_model", (q) =>
        q.eq("month", month).eq("feature", args.feature).eq("model", args.model),
      )
      .unique();
    if (row) {
      await ctx.db.patch(row._id, {
        calls: row.calls + 1,
        inputTokens: row.inputTokens + args.inputTokens,
        outputTokens: row.outputTokens + args.outputTokens,
        cacheReadTokens: row.cacheReadTokens + args.cacheReadTokens,
        cacheWriteTokens: row.cacheWriteTokens + args.cacheWriteTokens,
        cost: row.cost + cost,
      });
    } else {
      await ctx.db.insert("aiSpendMonthly", {
        month,
        feature: args.feature,
        model: args.model,
        calls: 1,
        inputTokens: args.inputTokens,
        outputTokens: args.outputTokens,
        cacheReadTokens: args.cacheReadTokens,
        cacheWriteTokens: args.cacheWriteTokens,
        cost,
      });
    }

    const settings = await aiSettings(ctx);
    const budget = settings?.monthlyBudget;
    if (!settings || !budget || settings.budgetAlertMonth === month) return;
    const { total } = await monthSpend(ctx, month);
    if (total < budget * BUDGET_ALERT_SHARE) return;
    await ctx.db.patch(settings._id, { budgetAlertMonth: month });
    await ctx.scheduler.runAfter(0, internal.aiUsage.alertOwner, { spent: total, budget });
  },
});

/** The budget DM. Sent once a month; if the owner's DMs are closed it's only logged. */
export const alertOwner = internalAction({
  args: { spent: v.number(), budget: v.number() },
  handler: async (ctx, { spent, budget }) => {
    const owner = optionalEnv("OTTO_OWNER_DISCORD_ID");
    if (!owner) {
      console.warn("AI spend passed 70% of the monthly budget, but OTTO_OWNER_DISCORD_ID isn't set");
      return;
    }
    const site = optionalEnv("SITE_URL")?.replace(/\/$/, "");
    const lines = [
      `Otto has spent ${formatUsd(spent)} on AI this month, ${Math.round((spent / budget) * 100)}% of the ${formatUsd(budget)} monthly budget.`,
      "Nothing is paused. This is the only alert this month.",
    ];
    if (site) lines.push(`[See AI spend](<${site}/staff/usage>)`);
    try {
      const sent = await sendDm(ctx, owner, { content: lines.join("\n"), allowed_mentions: { parse: [] } });
      if (!sent) console.warn("Couldn't DM the owner about AI spend: their DMs are closed to Otto");
    } catch (error) {
      console.error("Couldn't DM the owner about AI spend", error);
    }
  },
});

/** Calls older than 90 days. The monthly totals stay. */
export const prune = internalMutation({
  args: {},
  handler: async (ctx) => {
    const old = await ctx.db
      .query("aiCalls")
      .withIndex("by_at", (q) => q.lt("at", Date.now() - 90 * DAY))
      .take(1000);
    for (const row of old) await ctx.db.delete(row._id);
  },
});
