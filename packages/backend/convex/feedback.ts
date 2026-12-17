/**
 * Feedback for Otto's developer: ideas, bugs and anything else, from /feedback,
 * Apps → Send as feedback to Otto, or the dashboard. Each one is filed as a
 * Linear issue. Until LINEAR_API_KEY and LINEAR_TEAM_ID are set, feedback waits
 * here; run `feedback:sendWaiting` once they are.
 */
import { v, type Infer } from "convex/values";
import { internal } from "./_generated/api";
import type { Doc, Id } from "./_generated/dataModel";
import {
  internalAction,
  internalMutation,
  internalQuery,
  mutation,
  type ActionCtx,
  type MutationCtx,
} from "./_generated/server";
import { claudeConfigured, writeUpFeedback } from "./lib/claude";
import { CONTEXT_LIMITS, issueBody, issueTitle, vFeedbackWriteUp } from "./lib/feedbackIssue";
import { botMutation, fail, getDashboardDiscordId, getGuild } from "./lib/functions";
import { optionalEnv } from "./lib/env";
import { isOwner, limit } from "./lib/limits";
import { countUse } from "./lib/usage";

export const FEEDBACK_LIMITS = {
  // The per-day limit is feedbackPerDay in lib/limits.ts.
  noteMax: 1000,
  quoteMax: 1500,
};

const DAY = 24 * 60 * 60 * 1000;

const vKind = v.union(v.literal("idea"), v.literal("bug"), v.literal("other"));
type Kind = Infer<typeof vKind>;
const vQuote = v.object({ authorName: v.string(), content: v.string(), url: v.string() });
const vContext = v.array(v.object({ authorName: v.string(), content: v.string() }));

async function submit(
  ctx: MutationCtx,
  args: {
    userId: string;
    userName: string;
    guildId?: string;
    source: "discord" | "dashboard";
    kind: Kind;
    note: string;
    messageId?: string;
    quote?: Infer<typeof vQuote>;
    context?: Infer<typeof vContext>;
  },
) {
  const note = args.note.trim();
  if (note.length > FEEDBACK_LIMITS.noteMax) fail("INVALID", `Keep it under ${FEEDBACK_LIMITS.noteMax} characters.`);
  if (!note && !args.quote?.content.trim()) fail("INVALID", "Write a few words about it first.");

  if (!isOwner(args.userId)) {
    const perDay = await limit(ctx, "feedbackPerDay");
    const recent = await ctx.db
      .query("feedback")
      .withIndex("by_user", (q) => q.eq("userId", args.userId).gt("createdAt", Date.now() - DAY))
      .take(perDay);
    if (recent.length >= perDay) {
      fail("LIMIT", `You can send ${perDay} a day. Thanks for all of it! Try again tomorrow.`);
    }
  }
  if (args.messageId) {
    const already = await ctx.db
      .query("feedback")
      .withIndex("by_message", (q) => q.eq("messageId", args.messageId))
      .first();
    if (already) fail("DUPLICATE", "Someone already sent that message as feedback.");
  }

  const quote = args.quote && {
    ...args.quote,
    content: args.quote.content.slice(0, FEEDBACK_LIMITS.quoteMax),
  };
  const id = await ctx.db.insert("feedback", {
    userId: args.userId,
    userName: args.userName.slice(0, 100),
    guildId: args.guildId,
    source: args.source,
    kind: args.kind,
    note,
    messageId: args.messageId,
    quote,
    // Only with a quoted message: it's what the context is for.
    context: quote
      ? args.context?.slice(-CONTEXT_LIMITS.messages).map((m) => ({
          authorName: m.authorName.slice(0, CONTEXT_LIMITS.nameMax),
          content: m.content.slice(0, CONTEXT_LIMITS.contentMax),
        }))
      : undefined,
    state: "waiting",
    createdAt: Date.now(),
  });
  await ctx.scheduler.runAfter(0, internal.feedback.send, { id });
  await countUse(ctx, "feedback");
}

/** From Discord: /feedback or Apps → Send as feedback to Otto. */
export const submitFromBot = botMutation({
  args: {
    guildId: v.string(),
    userId: v.string(),
    userName: v.string(),
    kind: vKind,
    note: v.string(),
    messageId: v.optional(v.string()),
    quote: v.optional(vQuote),
    /** Messages before the quoted one, oldest first, for Claude's write-up. */
    context: v.optional(vContext),
  },
  handler: async (ctx, args) => {
    await submit(ctx, { ...args, source: "discord" });
  },
});

/** From the dashboard's account menu. */
export const submitFromDashboard = mutation({
  args: { kind: vKind, note: v.string(), guildId: v.optional(v.string()) },
  handler: async (ctx, { kind, note, guildId }) => {
    const discordId = await getDashboardDiscordId(ctx);
    if (!discordId) fail("UNAUTHENTICATED", "Sign in first.");
    const user = await ctx.db
      .query("users")
      .withIndex("by_discordId", (q) => q.eq("discordId", discordId))
      .unique();
    await submit(ctx, {
      userId: discordId,
      userName: user?.name ?? "Unknown",
      guildId,
      source: "dashboard",
      kind,
      note,
    });
  },
});

// ------------------------------------------------------------ Linear

export const get = internalQuery({
  args: { id: v.id("feedback") },
  handler: async (ctx, { id }) => {
    const feedback = await ctx.db.get(id);
    if (!feedback) return null;
    const guild = feedback.guildId ? await getGuild(ctx, feedback.guildId) : null;
    return { feedback, guildName: guild?.name };
  },
});

/** Filed: keep only what the limits need, not the text. */
export const markSent = internalMutation({
  args: { id: v.id("feedback"), linearUrl: v.string() },
  handler: async (ctx, { id, linearUrl }) => {
    await ctx.db.patch(id, {
      state: "sent",
      linearUrl,
      note: "",
      quote: undefined,
      context: undefined,
      writeUp: undefined,
      error: undefined,
    });
  },
});

/**
 * May Claude write this one up? Off while feedbackAiPerDay is 0 (the default),
 * and at most that many across every server in any 24 hours. Counts it when yes.
 */
export const claimWriteUp = internalMutation({
  args: { id: v.id("feedback") },
  handler: async (ctx, { id }) => {
    const feedback = await ctx.db.get(id);
    if (!feedback || feedback.writeUp) return false;
    const perDay = await limit(ctx, "feedbackAiPerDay");
    if (perDay === 0) return false;
    if (feedback.writeUpAt) return true; // Claimed before, but the write-up didn't come back.
    const recent = await ctx.db
      .query("feedback")
      .withIndex("by_write_up", (q) => q.gt("writeUpAt", Date.now() - DAY))
      .take(perDay);
    if (recent.length >= perDay) return false;
    await ctx.db.patch(id, { writeUpAt: Date.now() });
    return true;
  },
});

export const saveWriteUp = internalMutation({
  args: { id: v.id("feedback"), writeUp: vFeedbackWriteUp },
  handler: async (ctx, { id, writeUp }) => {
    if (await ctx.db.get(id)) await ctx.db.patch(id, { writeUp });
  },
});

export const markFailed = internalMutation({
  args: { id: v.id("feedback"), error: v.string() },
  handler: async (ctx, { id, error }) => {
    await ctx.db.patch(id, { error: error.slice(0, 500) });
  },
});

type GraphQLResponse<T> = { data?: T; errors?: { message: string }[] };

async function linear<T>(apiKey: string, query: string, variables: Record<string, unknown>): Promise<T> {
  const response = await fetch("https://api.linear.app/graphql", {
    method: "POST",
    headers: { "Content-Type": "application/json", Authorization: apiKey },
    body: JSON.stringify({ query, variables }),
  });
  const body = (await response.json().catch(() => ({}))) as GraphQLResponse<T>;
  if (!response.ok || body.errors?.length || !body.data) {
    throw new Error(`Linear ${response.status}: ${body.errors?.map((e) => e.message).join("; ") ?? "no data"}`);
  }
  return body.data;
}

/**
 * Label ids for the issue: the team's label named like the kind ("Bug", "Feature"/"Idea"),
 * plus LINEAR_EXTRA_LABEL (like "Test" on dev), if the team has them.
 */
async function labelsFor(apiKey: string, teamId: string, kind: Kind) {
  const names = kind === "bug" ? ["bug"] : kind === "idea" ? ["feature", "idea", "feature request"] : ["feedback"];
  const extra = optionalEnv("LINEAR_EXTRA_LABEL")?.toLowerCase();
  const data = await linear<{ team: { labels: { nodes: { id: string; name: string }[] } } }>(
    apiKey,
    `query($teamId: String!) { team(id: $teamId) { labels(first: 100) { nodes { id name } } } }`,
    { teamId },
  );
  const labels = data.team.labels.nodes;
  const kindLabel = labels.find((l) => names.includes(l.name.toLowerCase()));
  const extraLabel = extra ? labels.find((l) => l.name.toLowerCase() === extra) : undefined;
  return [kindLabel?.id, extraLabel?.id].filter((id): id is string => !!id);
}

/** Claude's write-up, if it's on and under today's cap. Never stops the filing: null on any failure. */
async function writeUp_(
  ctx: ActionCtx,
  id: Id<"feedback">,
  feedback: Doc<"feedback">,
  guildName: string | undefined,
) {
  if (!claudeConfigured() || !(await ctx.runMutation(internal.feedback.claimWriteUp, { id }))) return null;
  try {
    const writeUp = await writeUpFeedback({
      kind: feedback.kind,
      note: feedback.note,
      quote: feedback.quote,
      context: feedback.context,
      server: guildName,
    });
    await ctx.runMutation(internal.feedback.saveWriteUp, { id, writeUp });
    return writeUp;
  } catch (error) {
    console.warn(`Claude couldn't write up feedback ${id}; filing it as sent`, error);
    return null;
  }
}

/** File one feedback as a Linear issue. Leaves it waiting if Linear isn't set up. */
export const send = internalAction({
  args: { id: v.id("feedback") },
  handler: async (ctx, { id }) => {
    const apiKey = optionalEnv("LINEAR_API_KEY");
    const teamId = optionalEnv("LINEAR_TEAM_ID");
    const projectId = optionalEnv("LINEAR_PROJECT_ID");
    if (!apiKey || !teamId) return; // Waits until both are set; see sendWaiting.

    const found = await ctx.runQuery(internal.feedback.get, { id });
    if (!found || found.feedback.state === "sent") return;
    const { feedback, guildName } = found;
    const writeUp = feedback.writeUp ?? (await writeUp_(ctx, id, feedback, guildName));
    try {
      const labelIds = await labelsFor(apiKey, teamId, feedback.kind).catch(() => []);
      const data = await linear<{ issueCreate: { success: boolean; issue: { url: string } | null } }>(
        apiKey,
        `mutation($input: IssueCreateInput!) { issueCreate(input: $input) { success issue { url } } }`,
        {
          input: {
            teamId,
            ...(projectId ? { projectId } : {}),
            title: issueTitle(feedback, writeUp),
            description: issueBody(feedback, guildName, writeUp),
            ...(labelIds.length ? { labelIds } : {}),
          },
        },
      );
      if (!data.issueCreate.success || !data.issueCreate.issue) throw new Error("Linear didn't create the issue");
      await ctx.runMutation(internal.feedback.markSent, { id, linearUrl: data.issueCreate.issue.url });
    } catch (error) {
      console.error(`Filing feedback ${id} in Linear failed`, error);
      await ctx.runMutation(internal.feedback.markFailed, { id, error: String(error) });
    }
  },
});

/**
 * Send everything still waiting. Runs hourly, so feedback sent before Linear
 * was set up (or while it was down) goes through on its own. To send it right
 * away after setting the keys: `npx convex run feedback:sendWaiting`
 */
export const sendWaiting = internalMutation({
  args: {},
  handler: async (ctx) => {
    if (!optionalEnv("LINEAR_API_KEY") || !optionalEnv("LINEAR_TEAM_ID")) return { scheduled: 0 };
    const waiting = await ctx.db
      .query("feedback")
      .withIndex("by_state", (q) => q.eq("state", "waiting"))
      .take(100);
    for (const [i, f] of waiting.entries()) {
      // A second apart, to go easy on Linear's rate limits.
      await ctx.scheduler.runAfter(i * 1000, internal.feedback.send, { id: f._id as Id<"feedback"> });
    }
    return { scheduled: waiting.length };
  },
});

/** Filed feedback older than 90 days: only kept for the limits and duplicate check. */
export const prune = internalMutation({
  args: {},
  handler: async (ctx) => {
    const old = (
      await ctx.db
        .query("feedback")
        .withIndex("by_state", (q) => q.eq("state", "sent"))
        .take(500)
    ).filter((f) => f.createdAt < Date.now() - 90 * DAY);
    for (const f of old) await ctx.db.delete(f._id);
  },
});
