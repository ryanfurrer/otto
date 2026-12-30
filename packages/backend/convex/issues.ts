/**
 * The staff Issues page: Otto's Linear issues, and filing new ones.
 *
 * The page reads a short-lived copy in `linearIssues`. Opening the page calls
 * `refresh`, which asks Linear again at most once a minute, so many renders
 * (or many staff) never mean many Linear calls. Every staff member sees the
 * issues; `canFileIssues` says who can file them.
 */
import { v } from "convex/values";
import { internal } from "./_generated/api";
import { internalMutation, internalQuery } from "./_generated/server";
import { action, reportError } from "./lib/reportError";
import { fail } from "./lib/functions";
import {
  createLinearIssue,
  fetchTeamIssues,
  kindLabels,
  linearConfig,
  teamLabels,
  type CachedIssue,
} from "./lib/linear";
import { closeKept, requireStaff, staffLog, staffQuery, type StaffRole } from "./staff";

/** Who can file issues: Editors and up. Viewers can see them but not file. `list`, `create` and the page's New issue button all go through here. */
export function canFileIssues(role: StaffRole) {
  return role !== "viewer";
}

/** Why someone can't file, for the API. The page says it in its intro. */
const CANT_FILE = "Viewers can't file issues. Ask an admin to make you an editor.";

/** How long the copy is good for before opening the page asks Linear again. */
export const REFRESH_EVERY_MS = 60_000;
/** The most issues kept (and shown). */
const MAX_ISSUES = 500;

export const ISSUE_LIMITS = { titleMax: 200, descriptionMax: 10_000 };

const vKind = v.union(v.literal("idea"), v.literal("improvement"), v.literal("bug"), v.literal("other"));

const vCachedIssue = v.object({
  issueId: v.string(),
  identifier: v.string(),
  title: v.string(),
  url: v.string(),
  stateName: v.string(),
  stateType: v.string(),
  stateColor: v.optional(v.string()),
  priority: v.number(),
  priorityLabel: v.string(),
  labels: v.array(v.object({ name: v.string(), color: v.string() })),
  updatedAt: v.number(),
  completedAt: v.optional(v.number()),
});

/** The issues, newest change first, and how fresh they are. */
export const list = staffQuery({
  args: {},
  handler: async (ctx) => {
    const configured = linearConfig() !== null;
    const sync = await ctx.db.query("linearSync").first();
    const rows = await ctx.db.query("linearIssues").withIndex("by_updatedAt").order("desc").take(MAX_ISSUES);
    return {
      configured,
      /** Whether this person can file issues. */
      canFile: canFileIssues(ctx.role),
      refreshedAt: sync?.refreshedAt ?? null,
      error: sync?.error ?? null,
      issues: configured
        ? rows.map(({ _id, _creationTime, ...issue }) => ({ ...issue, id: _id }))
        : [],
    };
  },
});

/** Who's asking, for actions: throws unless they're staff and set up. */
export const staffMember = internalQuery({
  args: {},
  handler: async (ctx) => {
    const { me, role } = await requireStaff(ctx);
    return { discordId: me.discordId, name: me.name, canFile: canFileIssues(role) };
  },
});

/** Start a refresh unless one started in the last minute. True when this caller should go ahead. */
export const claimRefresh = internalMutation({
  args: {},
  handler: async (ctx): Promise<boolean> => {
    const now = Date.now();
    const sync = await ctx.db.query("linearSync").first();
    if (sync && now - sync.startedAt < REFRESH_EVERY_MS) return false;
    if (sync) await ctx.db.patch(sync._id, { startedAt: now });
    else await ctx.db.insert("linearSync", { startedAt: now });
    return true;
  },
});

/** Replace the copy with what Linear just sent. */
export const saveIssues = internalMutation({
  args: { issues: v.array(vCachedIssue) },
  handler: async (ctx, { issues }) => {
    for (const row of await ctx.db.query("linearIssues").take(MAX_ISSUES * 2)) await ctx.db.delete(row._id);
    for (const issue of issues.slice(0, MAX_ISSUES)) await ctx.db.insert("linearIssues", issue);
    const sync = await ctx.db.query("linearSync").first();
    const done = { refreshedAt: Date.now(), error: undefined };
    if (sync) await ctx.db.patch(sync._id, done);
    else await ctx.db.insert("linearSync", { startedAt: done.refreshedAt, ...done });
  },
});

export const saveError = internalMutation({
  args: { error: v.string() },
  handler: async (ctx, { error }) => {
    const sync = await ctx.db.query("linearSync").first();
    if (sync) await ctx.db.patch(sync._id, { error: error.slice(0, 300) });
  },
});

/**
 * Ask Linear for the team's issues, unless someone did in the last minute.
 * The page calls this when it opens; `list` updates on its own when it's done.
 */
export const refresh = action({
  args: {},
  handler: async (ctx): Promise<{ refreshed: boolean }> => {
    await ctx.runQuery(internal.issues.staffMember, {});
    const config = linearConfig();
    if (!config) return { refreshed: false };
    if (!(await ctx.runMutation(internal.issues.claimRefresh, {}))) return { refreshed: false };
    try {
      const issues = await fetchTeamIssues(config.apiKey, config.teamId);
      await ctx.runMutation(internal.issues.saveIssues, { issues });
      return { refreshed: true };
    } catch (error) {
      await reportError("Refreshing Linear issues failed", error);
      await ctx.runMutation(internal.issues.saveError, { error: errorText(error) });
      return { refreshed: false };
    }
  },
});

/** A new issue: in the staff audit log, and in the copy so it shows right away. */
export const recordCreated = internalMutation({
  args: { actorId: v.string(), issue: vCachedIssue, closes: v.optional(v.array(v.id("keptAnswers"))) },
  handler: async (ctx, { actorId, issue, closes }) => {
    await staffLog(ctx, actorId, "linear.create", `${issue.identifier}: ${issue.title}`);
    const existing = await ctx.db
      .query("linearIssues")
      .withIndex("by_issueId", (q) => q.eq("issueId", issue.issueId))
      .unique();
    if (existing) await ctx.db.replace(existing._id, issue);
    else await ctx.db.insert("linearIssues", issue);
    if (closes) await closeKept(ctx, actorId, closes, "fixPrompt");
  },
});

/** What the person wrote, plus who filed it from where. */
export function issueDescription(description: string, filedBy: string) {
  const footer = `_Filed by ${filedBy} from Otto's staff area._`;
  return description.trim() ? `${description.trim()}\n\n${footer}` : footer;
}

/**
 * File a new issue in Otto's Linear team, for staff who can (`canFileIssues`). The kind becomes a label, like
 * feedback's ("Bug", "Feature"/"Idea", "Improvement", "Feedback" for Other),
 * when the team has one.
 */
export const create = action({
  args: {
    title: v.string(),
    description: v.string(),
    kind: vKind,
    /** 0 none, 1 urgent, 2 high, 3 medium, 4 low. */
    priority: v.number(),
    /** Not-useful answers this fixes: once it's filed, they're closed and their text is deleted. */
    closes: v.optional(v.array(v.id("keptAnswers"))),
  },
  handler: async (ctx, args): Promise<{ identifier: string; title: string; url: string }> => {
    const me = await ctx.runQuery(internal.issues.staffMember, {});
    if (!me.canFile) fail("FORBIDDEN", CANT_FILE);
    const config = linearConfig();
    if (!config) fail("LINEAR", "Linear isn't set up. Set LINEAR_API_KEY and LINEAR_TEAM_ID on the deployment.");

    const title = args.title.trim().replace(/\s+/g, " ");
    if (!title) fail("INVALID", "Give it a title.");
    if (title.length > ISSUE_LIMITS.titleMax) fail("INVALID", `Keep the title to ${ISSUE_LIMITS.titleMax} characters or fewer.`);
    if (args.description.length > ISSUE_LIMITS.descriptionMax) {
      fail("INVALID", `Keep the description to ${ISSUE_LIMITS.descriptionMax.toLocaleString("en-US")} characters or fewer.`);
    }
    if (!Number.isInteger(args.priority) || args.priority < 0 || args.priority > 4) fail("INVALID", "Pick a priority.");
    if (args.closes && !(await ctx.runQuery(internal.keptAnswers.anyWaiting, { ids: args.closes }))) {
      fail("GONE", "These answers aren't waiting anymore. Someone may have already reviewed them.");
    }

    const labels = await teamLabels(config.apiKey, config.teamId).catch(() => []);
    const labelIds = kindLabels(labels, args.kind);
    let issue: CachedIssue;
    try {
      issue = await createLinearIssue(config.apiKey, {
        teamId: config.teamId,
        ...(config.projectId ? { projectId: config.projectId } : {}),
        title,
        description: issueDescription(args.description, me.name),
        priority: args.priority,
        ...(labelIds.length ? { labelIds } : {}),
      });
    } catch (error) {
      await reportError("Creating a Linear issue failed", error);
      fail("LINEAR", `Linear said no: ${errorText(error)}`);
    }
    await ctx.runMutation(internal.issues.recordCreated, { actorId: me.discordId, issue, closes: args.closes });
    return { identifier: issue.identifier, title: issue.title, url: issue.url };
  },
});

function errorText(error: unknown) {
  return (error instanceof Error ? error.message : String(error)).slice(0, 300);
}
