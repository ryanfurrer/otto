/**
 * Feedback for Otto's developer: ideas, bugs and anything else, from /feedback,
 * Apps → Send as feedback to Otto, or the dashboard. Each one is filed as a
 * Linear issue (a list of unrelated items becomes one issue per distinct group, similar small items
 * combined, linked as related), or, when Claude wrote it up and finds an open issue in Otto's
 * project (LINEAR_PROJECT_ID) that's the same request, added to that issue as a
 * comment. Until LINEAR_API_KEY and LINEAR_TEAM_ID are set, feedback waits here;
 * run `feedback:sendWaiting` once they are.
 */
import { v, type Infer } from "convex/values";
import { internal } from "./_generated/api";
import type { Doc, Id } from "./_generated/dataModel";
import {
  internalMutation,
  internalQuery,
  mutation,
  query,
  type ActionCtx,
  type MutationCtx,
} from "./_generated/server";
import { aiSettings } from "./lib/aiFeatures";
import { internalAction, reportError } from "./lib/reportError";
import { claudeConfigured, matchFeedback, writeUpFeedback, type MatchCandidate } from "./lib/claude";
import {
  CONTEXT_LIMITS,
  commentBody,
  issueBody,
  issueTitle,
  kindLabels,
  searchWords,
  vFeedbackWriteUp,
  type FeedbackWriteUp,
  type LinearLabel,
} from "./lib/feedbackIssue";
import { botMutation, botQuery, fail, getDashboardDiscordId, getGuild } from "./lib/functions";
import { optionalEnv } from "./lib/env";
import { linear, teamLabels } from "./lib/linear";
import { DASHBOARD_WRITE_UPS_PER_DAY, isOwner, limit } from "./lib/limits";
import { countUse } from "./lib/usage";

export const FEEDBACK_LIMITS = {
  // The per-day limit is feedbackPerDay in lib/limits.ts.
  noteMax: 1000,
  quoteMax: 1500,
};

const DAY = 24 * 60 * 60 * 1000;

/** idea: something new. improvement: something that exists, made better. */
const vKind = v.union(v.literal("idea"), v.literal("improvement"), v.literal("bug"), v.literal("other"));
type Kind = Infer<typeof vKind>;
const vQuote = v.object({ authorName: v.string(), content: v.string(), url: v.string() });
/** `bot`: written by a bot. Those are left out, so Claude only reads what people said. */
const vContext = v.array(v.object({ authorName: v.string(), content: v.string(), bot: v.optional(v.boolean()) }));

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
  if (note.length > FEEDBACK_LIMITS.noteMax) fail("INVALID", `Keep it to ${FEEDBACK_LIMITS.noteMax} characters or fewer.`);
  if (!note && !args.quote?.content.trim()) fail("INVALID", "Write a few words about it first.");

  if (!isOwner(args.userId)) {
    const perDay = await limit(ctx, "feedbackPerDay");
    const recent = await ctx.db
      .query("feedback")
      .withIndex("by_user", (q) => q.eq("userId", args.userId).gt("createdAt", Date.now() - DAY))
      .take(perDay);
    if (recent.length >= perDay) {
      fail("LIMIT", `You've reached the feedback limit (${perDay} a day). Thanks for all of it! Try again later.`);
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
      ? args.context
          ?.filter((m) => !m.bot)
          .slice(-CONTEXT_LIMITS.messages)
          .map((m) => ({
          authorName: m.authorName.slice(0, CONTEXT_LIMITS.nameMax),
          content: m.content.slice(0, CONTEXT_LIMITS.contentMax),
        }))
      : undefined,
    state: "waiting",
    createdAt: Date.now(),
  });
  await ctx.scheduler.runAfter(0, internal.feedback.send, { id });
  await countUse(ctx, "feedback");
  return id;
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
    return await submit(ctx, { ...args, source: "discord" });
  },
});

/**
 * How it was filed, for the bot to update its thanks: null until it reaches
 * Linear (or if it's gone), else whether it went onto an existing issue.
 */
export const filing = botQuery({
  args: { id: v.id("feedback") },
  handler: async (ctx, { id }) => {
    const feedback = await ctx.db.get(id);
    if (!feedback || feedback.state !== "sent") return null;
    return { addedToExisting: feedback.addedToExisting === true };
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
    return await submit(ctx, {
      userId: discordId,
      userName: user?.name ?? "Unknown",
      guildId,
      source: "dashboard",
      kind,
      note,
    });
  },
});

/**
 * Same as `filing`, for the dashboard's toast: only for the signed-in person's
 * own feedback (null otherwise), so it can say when it was added to an existing issue.
 */
export const filingFromDashboard = query({
  args: { id: v.id("feedback") },
  handler: async (ctx, { id }) => {
    const discordId = await getDashboardDiscordId(ctx);
    if (!discordId) return null;
    const feedback = await ctx.db.get(id);
    if (!feedback || feedback.userId !== discordId || feedback.state !== "sent") return null;
    return { addedToExisting: feedback.addedToExisting === true };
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
  args: {
    id: v.id("feedback"),
    linearUrl: v.string(),
    /** Every issue, when the feedback was split into several. */
    linearUrls: v.optional(v.array(v.string())),
    addedToExisting: v.optional(v.boolean()),
  },
  handler: async (ctx, { id, linearUrl, linearUrls, addedToExisting }) => {
    await ctx.db.patch(id, {
      state: "sent",
      linearUrl,
      linearUrls,
      addedToExisting: addedToExisting || undefined,
      duplicateOf: undefined,
      note: "",
      quote: undefined,
      context: undefined,
      writeUp: undefined,
      writeUps: undefined,
      filedIssues: undefined,
      error: undefined,
    });
  },
});

/** One of several issues is made: remember it, so a retry doesn't make it again. */
export const markIssueFiled = internalMutation({
  args: { id: v.id("feedback"), issue: v.object({ id: v.string(), identifier: v.string(), url: v.string() }) },
  handler: async (ctx, { id, issue }) => {
    const feedback = await ctx.db.get(id);
    if (feedback) await ctx.db.patch(id, { filedIssues: [...(feedback.filedIssues ?? []), issue] });
  },
});

/**
 * May Claude write this one up? Counts it when yes.
 * - From a server (Discord): unless the server turned off Feedback write-ups
 *   (on by default), and while staff's feedbackAiPerDay is above 0 (0 turns
 *   it off). At most that many across every server in any 24 hours.
 * - From the dashboard: product support, so always, up to
 *   DASHBOARD_WRITE_UPS_PER_DAY per person. It doesn't use up feedbackAiPerDay.
 */
export const claimWriteUp = internalMutation({
  args: { id: v.id("feedback") },
  handler: async (ctx, { id }) => {
    const feedback = await ctx.db.get(id);
    if (!feedback || feedback.writeUp || feedback.writeUps) return false;
    if (feedback.source === "dashboard") return await claimDashboardWriteUp(ctx, feedback);
    if (!feedback.guildId) return false;
    const guild = await getGuild(ctx, feedback.guildId);
    if (!guild || !aiSettings(guild).feedbackWriteUps) return false;
    const perDay = await limit(ctx, "feedbackAiPerDay");
    if (perDay === 0) return false;
    if (feedback.writeUpAt) return true; // Claimed before, but the write-up didn't come back.
    const recent = await ctx.db
      .query("feedback")
      .withIndex("by_write_up", (q) => q.gt("writeUpAt", Date.now() - DAY))
      .filter((q) => q.neq(q.field("source"), "dashboard"))
      .take(perDay);
    if (recent.length >= perDay) return false;
    await ctx.db.patch(id, { writeUpAt: Date.now() });
    return true;
  },
});

async function claimDashboardWriteUp(ctx: MutationCtx, feedback: Doc<"feedback">) {
  if (feedback.writeUpAt) return true; // Claimed before, but the write-up didn't come back.
  if (!isOwner(feedback.userId)) {
    const since = Date.now() - DAY;
    const theirs = await ctx.db
      .query("feedback")
      .withIndex("by_user", (q) => q.eq("userId", feedback.userId).gt("createdAt", since))
      .filter((q) => q.and(q.eq(q.field("source"), "dashboard"), q.gt(q.field("writeUpAt"), since)))
      .take(DASHBOARD_WRITE_UPS_PER_DAY);
    if (theirs.length >= DASHBOARD_WRITE_UPS_PER_DAY) return false;
  }
  await ctx.db.patch(feedback._id, { writeUpAt: Date.now() });
  return true;
}

export const saveWriteUp = internalMutation({
  args: { id: v.id("feedback"), writeUps: v.array(vFeedbackWriteUp) },
  handler: async (ctx, { id, writeUps }) => {
    if (await ctx.db.get(id)) await ctx.db.patch(id, { writeUps });
  },
});

const vMatch = v.union(v.literal("none"), v.object({ issueId: v.string(), url: v.string() }));
type Match = Infer<typeof vMatch>;

export const saveMatch = internalMutation({
  args: { id: v.id("feedback"), duplicateOf: vMatch },
  handler: async (ctx, { id, duplicateOf }) => {
    if (await ctx.db.get(id)) await ctx.db.patch(id, { duplicateOf });
  },
});

export const markFailed = internalMutation({
  args: { id: v.id("feedback"), error: v.string() },
  handler: async (ctx, { id, error }) => {
    await ctx.db.patch(id, { error: error.slice(0, 500) });
  },
});

export const cachedLabel = internalQuery({
  args: { teamId: v.string(), name: v.string() },
  handler: async (ctx, { teamId, name }): Promise<string | null> => {
    const row = await ctx.db
      .query("linearLabels")
      .withIndex("by_team_name", (q) => q.eq("teamId", teamId).eq("name", name))
      .unique();
    return row?.labelId ?? null;
  },
});

/** Remember a label's id, or forget it (`labelId: null`) when Linear no longer takes it. */
export const cacheLabel = internalMutation({
  args: { teamId: v.string(), name: v.string(), labelId: v.union(v.string(), v.null()) },
  handler: async (ctx, { teamId, name, labelId }) => {
    const row = await ctx.db
      .query("linearLabels")
      .withIndex("by_team_name", (q) => q.eq("teamId", teamId).eq("name", name))
      .unique();
    if (labelId === null) {
      if (row) await ctx.db.delete(row._id);
    } else if (row) {
      if (row.labelId !== labelId) await ctx.db.patch(row._id, { labelId });
    } else {
      await ctx.db.insert("linearLabels", { teamId, name, labelId });
    }
  },
});

/**
 * The label for a write-up's area, like "Trackers and leaderboards" or "Other": the cached id,
 * else the team's label with that name, else a new one. Undefined if it can't.
 */
async function areaLabel(
  ctx: ActionCtx,
  apiKey: string,
  teamId: string,
  area: string,
  labels: LinearLabel[],
): Promise<string | undefined> {
  const name = area.toLowerCase();
  try {
    const cached = await ctx.runQuery(internal.feedback.cachedLabel, { teamId, name });
    if (cached) return cached;
    let labelId = labels.find((l) => l.name.toLowerCase() === name)?.id;
    if (!labelId) {
      const data = await linear<{ issueLabelCreate: { success: boolean; issueLabel: { id: string } | null } }>(
        apiKey,
        `mutation($input: IssueLabelCreateInput!) { issueLabelCreate(input: $input) { success issueLabel { id } } }`,
        { input: { teamId, name: area } },
      );
      labelId = data.issueLabelCreate.issueLabel?.id;
    }
    if (labelId) await ctx.runMutation(internal.feedback.cacheLabel, { teamId, name, labelId });
    return labelId;
  } catch (error) {
    console.warn(`Couldn't find or make the Linear label "${area}"`, error);
    return undefined;
  }
}

type FiledIssue = { id: string; identifier: string; url: string };

async function createIssue(apiKey: string, input: Record<string, unknown>): Promise<FiledIssue> {
  const data = await linear<{ issueCreate: { success: boolean; issue: FiledIssue | null } }>(
    apiKey,
    `mutation($input: IssueCreateInput!) { issueCreate(input: $input) { success issue { id identifier url } } }`,
    { input },
  );
  if (!data.issueCreate.success || !data.issueCreate.issue) throw new Error("Linear didn't create the issue");
  return data.issueCreate.issue;
}

/**
 * Link the issues made from one feedback as related, each to the first (Linear shows
 * the link on both). A link that fails is skipped: the issues say they're related anyway.
 */
async function relateIssues(apiKey: string, issues: FiledIssue[]) {
  for (const issue of issues.slice(1)) {
    try {
      await linear(
        apiKey,
        `mutation($input: IssueRelationCreateInput!) { issueRelationCreate(input: $input) { success } }`,
        { input: { issueId: issue.id, relatedIssueId: issues[0].id, type: "related" } },
      );
    } catch (error) {
      console.warn(`Couldn't link ${issue.identifier} to ${issues[0].identifier}`, error);
    }
  }
}

type OpenIssue = MatchCandidate & { id: string; url: string };

/**
 * Open issues in Otto's project with any of `words` in their title, most matching
 * words first, at most `max`. Done and canceled issues (duplicates too) are left out.
 */
async function searchOpenIssues(apiKey: string, projectId: string, words: string[], max = 5): Promise<OpenIssue[]> {
  if (!words.length) return [];
  const data = await linear<{ issues: { nodes: (Omit<OpenIssue, "description"> & { description: string | null })[] } }>(
    apiKey,
    `query($filter: IssueFilter) { issues(first: 25, filter: $filter) { nodes { id identifier title url description } } }`,
    {
      filter: {
        project: { id: { eq: projectId } },
        state: { type: { nin: ["completed", "canceled"] } },
        or: words.map((word) => ({ title: { containsIgnoreCase: word } })),
      },
    },
  );
  const hits = (title: string) => words.filter((w) => title.toLowerCase().includes(w)).length;
  return data.issues.nodes
    .map((issue) => ({ ...issue, description: issue.description ?? "" }))
    .sort((a, b) => hits(b.title) - hits(a.title))
    .slice(0, max);
}

/**
 * The open issue that's the same request, or "none" (saved, so a retry doesn't
 * ask again). Null if the search or Claude fails: then it's filed as a new issue.
 * Only for feedback with a write-up, so it's behind the same switch and daily cap.
 */
async function findMatch(
  ctx: ActionCtx,
  id: Id<"feedback">,
  feedback: Doc<"feedback">,
  writeUp: FeedbackWriteUp,
  linearKeys: { apiKey: string; projectId: string },
): Promise<Match | null> {
  try {
    const candidates = await searchOpenIssues(linearKeys.apiKey, linearKeys.projectId, searchWords(writeUp.title));
    const identifier = await matchFeedback({ kind: feedback.kind, writeUp }, candidates, {
      ctx,
      feature: "feedbackWriteUp",
      guildId: feedback.source === "dashboard" ? undefined : feedback.guildId,
    });
    const issue = candidates.find((c) => c.identifier === identifier);
    const match: Match = issue ? { issueId: issue.id, url: issue.url } : "none";
    await ctx.runMutation(internal.feedback.saveMatch, { id, duplicateOf: match });
    return match;
  } catch (error) {
    console.warn(`Couldn't check feedback ${id} against open issues; filing it as a new one`, error);
    return null;
  }
}

async function addComment(apiKey: string, issueId: string, body: string) {
  const data = await linear<{ commentCreate: { success: boolean } }>(
    apiKey,
    `mutation($input: CommentCreateInput!) { commentCreate(input: $input) { success } }`,
    { input: { issueId, body } },
  );
  if (!data.commentCreate.success) throw new Error("Linear didn't add the comment");
}

/**
 * Claude's write-up, if it's allowed (see claimWriteUp): one issue's, or several when the
 * feedback is a list of unrelated items. Never stops the filing: null on any failure.
 */
async function writeUp_(
  ctx: ActionCtx,
  id: Id<"feedback">,
  feedback: Doc<"feedback">,
  guildName: string | undefined,
): Promise<FeedbackWriteUp[] | null> {
  if (!claudeConfigured() || !(await ctx.runMutation(internal.feedback.claimWriteUp, { id }))) return null;
  try {
    const writeUps = await writeUpFeedback({
      kind: feedback.kind,
      note: feedback.note,
      quote: feedback.quote,
      context: feedback.context,
      server: guildName,
    }, {
      ctx,
      feature: "feedbackWriteUp",
      // Dashboard feedback is product support, not the server's use, even from its pages.
      guildId: feedback.source === "dashboard" ? undefined : feedback.guildId,
    });
    await ctx.runMutation(internal.feedback.saveWriteUp, { id, writeUps });
    return writeUps;
  } catch (error) {
    console.warn(`Claude couldn't write up feedback ${id}; filing it as sent`, error);
    return null;
  }
}

/**
 * File one feedback as a Linear issue, or as a comment on an open issue that's
 * the same request (only with a write-up). Leaves it waiting if Linear isn't set up.
 */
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
    const writeUps =
      feedback.writeUps ?? (feedback.writeUp ? [feedback.writeUp] : await writeUp_(ctx, id, feedback, guildName)) ?? [];
    // Only a single issue is checked against open ones: a list split into several
    // is always filed as new issues (each would need its own search and check).
    const writeUp = writeUps.length === 1 ? writeUps[0] : null;
    // Only Otto's project is searched, so issues filed by hand elsewhere in the
    // team never match. Without LINEAR_PROJECT_ID there's no check: it's filed
    // as a new issue, as before.
    const match =
      writeUp && projectId
        ? (feedback.duplicateOf ?? (await findMatch(ctx, id, feedback, writeUp, { apiKey, projectId })))
        : null;
    if (writeUp && match && match !== "none") {
      try {
        await addComment(apiKey, match.issueId, commentBody(feedback, guildName, writeUp));
        await ctx.runMutation(internal.feedback.markSent, { id, linearUrl: match.url, addedToExisting: true });
        return;
      } catch (error) {
        // Never lose it: file it as a new issue instead.
        console.warn(`Adding feedback ${id} to an existing issue failed; filing it as a new one`, error);
      }
    }
    try {
      const labels = await teamLabels(apiKey, teamId).catch(() => []);
      // One issue per write-up, or one without a write-up. With several, the ones already
      // made (an earlier try got partway) are kept and filing carries on after them.
      const drafts: (FeedbackWriteUp | null)[] = writeUps.length ? writeUps : [null];
      const many = drafts.length > 1;
      const filed: FiledIssue[] = many ? [...(feedback.filedIssues ?? [])] : [];
      for (let i = filed.length; i < drafts.length; i++) {
        const draft = drafts[i];
        const kind = draft?.kind ?? feedback.kind;
        const labelIds = kindLabels(labels, kind, optionalEnv("LINEAR_EXTRA_LABEL"));
        const areaId = draft ? await areaLabel(ctx, apiKey, teamId, draft.area, labels) : undefined;
        const part = many ? { index: i, total: drafts.length, earlier: filed.map((f) => f.identifier) } : undefined;
        const input = {
          teamId,
          ...(projectId ? { projectId } : {}),
          title: issueTitle(feedback, draft),
          description: issueBody(feedback, guildName, draft, part),
        };
        const withLabels = (ids: string[]) => (ids.length ? { ...input, labelIds: ids } : input);
        let issue: FiledIssue;
        try {
          issue = await createIssue(apiKey, withLabels(areaId ? [...labelIds, areaId] : labelIds));
        } catch (error) {
          if (!areaId) throw error;
          // The cached area label may be gone from Linear: forget it and file without it.
          console.warn(`Filing feedback ${id} with its area label failed; trying without it`, error);
          await ctx.runMutation(internal.feedback.cacheLabel, { teamId, name: draft!.area.toLowerCase(), labelId: null });
          issue = await createIssue(apiKey, withLabels(labelIds));
        }
        filed.push(issue);
        if (many) await ctx.runMutation(internal.feedback.markIssueFiled, { id, issue });
      }
      if (many) await relateIssues(apiKey, filed);
      await ctx.runMutation(internal.feedback.markSent, {
        id,
        linearUrl: filed[0].url,
        ...(many ? { linearUrls: filed.map((f) => f.url) } : {}),
      });
    } catch (error) {
      await reportError("Filing feedback in Linear failed", error, { id });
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
