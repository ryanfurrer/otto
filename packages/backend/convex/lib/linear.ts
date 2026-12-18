/**
 * Otto's Linear client: one GraphQL call at a time, with the deployment's
 * LINEAR_API_KEY. Used by feedback (filing members' feedback) and the staff
 * Issues page. Never log or return the key.
 */
import { optionalEnv } from "./env";

const ENDPOINT = "https://api.linear.app/graphql";

type GraphQLResponse<T> = { data?: T; errors?: { message: string }[] };

/** Linear's key and team, or null until both are set on the deployment. */
export function linearConfig() {
  const apiKey = optionalEnv("LINEAR_API_KEY");
  const teamId = optionalEnv("LINEAR_TEAM_ID");
  if (!apiKey || !teamId) return null;
  return { apiKey, teamId, projectId: optionalEnv("LINEAR_PROJECT_ID") };
}

export async function linear<T>(apiKey: string, query: string, variables: Record<string, unknown>): Promise<T> {
  const response = await fetch(ENDPOINT, {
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

export type LinearLabel = { id: string; name: string };

/** The team's labels (the first 250). */
export async function teamLabels(apiKey: string, teamId: string): Promise<LinearLabel[]> {
  const data = await linear<{ team: { labels: { nodes: LinearLabel[] } } }>(
    apiKey,
    `query($teamId: String!) { team(id: $teamId) { labels(first: 250) { nodes { id name } } } }`,
    { teamId },
  );
  return data.team.labels.nodes;
}

/** What an issue is. Feedback uses idea, bug and other; staff can also file an improvement. */
export type IssueKind = "idea" | "improvement" | "bug" | "other";

/** Label names (lowercase) each kind looks for in the team, first match wins. */
const KIND_LABEL_NAMES: Record<IssueKind, string[]> = {
  bug: ["bug"],
  idea: ["feature", "idea", "feature request"],
  improvement: ["improvement", "enhancement"],
  other: ["feedback"],
};

/**
 * Label ids for an issue: the team's label named like the kind ("Bug", "Feature"/"Idea"),
 * plus LINEAR_EXTRA_LABEL (like "Test" on dev), if the team has them. `noOtherLabel`
 * leaves "other" without one, for issues that aren't member feedback.
 */
export function kindLabels(labels: LinearLabel[], kind: IssueKind, options: { noOtherLabel?: boolean } = {}) {
  const names = kind === "other" && options.noOtherLabel ? [] : KIND_LABEL_NAMES[kind];
  const extra = optionalEnv("LINEAR_EXTRA_LABEL")?.toLowerCase();
  const kindLabel = names.map((name) => labels.find((l) => l.name.toLowerCase() === name)).find((l) => l);
  const extraLabel = extra ? labels.find((l) => l.name.toLowerCase() === extra) : undefined;
  return [kindLabel?.id, extraLabel?.id].filter((id): id is string => !!id);
}

// ------------------------------------------------------------ issues

/** Linear's workflow state types. */
export type StateType = "triage" | "backlog" | "unstarted" | "started" | "completed" | "canceled";

/** The fields the Issues page shows, as Linear returns them. */
export const ISSUE_FIELDS = `
  id identifier title url priority priorityLabel updatedAt completedAt
  state { name type color }
  labels(first: 10) { nodes { name color } }
`;

export type LinearIssueNode = {
  id: string;
  identifier: string;
  title: string;
  url: string;
  priority: number;
  priorityLabel: string;
  updatedAt: string;
  completedAt: string | null;
  state: { name: string; type: string; color: string } | null;
  labels: { nodes: { name: string; color: string }[] } | null;
};

/** One issue as Otto keeps it. Dates are milliseconds. */
export type CachedIssue = {
  issueId: string;
  identifier: string;
  title: string;
  url: string;
  stateName: string;
  stateType: StateType;
  stateColor?: string;
  priority: number;
  priorityLabel: string;
  labels: { name: string; color: string }[];
  updatedAt: number;
  completedAt?: number;
};

const STATE_TYPES: StateType[] = ["triage", "backlog", "unstarted", "started", "completed", "canceled"];

export function toCachedIssue(node: LinearIssueNode): CachedIssue {
  const type = node.state?.type as StateType | undefined;
  const priority = Number.isInteger(node.priority) && node.priority >= 0 && node.priority <= 4 ? node.priority : 0;
  const completedAt = node.completedAt ? Date.parse(node.completedAt) : NaN;
  return {
    issueId: node.id,
    identifier: node.identifier,
    title: node.title.slice(0, 300),
    url: node.url,
    stateName: node.state?.name ?? "Unknown",
    stateType: type && STATE_TYPES.includes(type) ? type : "backlog",
    ...(node.state?.color ? { stateColor: node.state.color } : {}),
    priority,
    priorityLabel: node.priorityLabel || "No priority",
    labels: (node.labels?.nodes ?? []).slice(0, 10).map((l) => ({ name: l.name, color: l.color })),
    updatedAt: Date.parse(node.updatedAt) || 0,
    ...(Number.isFinite(completedAt) ? { completedAt } : {}),
  };
}

/** How far back "Done recently" goes. */
export const DONE_RECENTLY_MS = 14 * 24 * 60 * 60 * 1000;
/** At most this many pages of 100 issues per refresh. */
const MAX_PAGES = 5;

/**
 * The team's open issues (anything not done or canceled), plus those done in
 * the last 14 days, most recently updated first. Up to 500.
 */
export async function fetchTeamIssues(apiKey: string, teamId: string, now = Date.now()): Promise<CachedIssue[]> {
  const filter = {
    team: { id: { eq: teamId } },
    or: [
      { state: { type: { nin: ["completed", "canceled"] } } },
      { completedAt: { gt: new Date(now - DONE_RECENTLY_MS).toISOString() } },
    ],
  };
  const issues: CachedIssue[] = [];
  let after: string | null = null;
  for (let page = 0; page < MAX_PAGES; page++) {
    const data: {
      issues: { nodes: LinearIssueNode[]; pageInfo: { hasNextPage: boolean; endCursor: string | null } };
    } = await linear(
      apiKey,
      `query($filter: IssueFilter, $after: String) {
        issues(first: 100, after: $after, filter: $filter, orderBy: updatedAt) {
          nodes { ${ISSUE_FIELDS} }
          pageInfo { hasNextPage endCursor }
        }
      }`,
      { filter, after },
    );
    issues.push(...data.issues.nodes.map(toCachedIssue));
    if (!data.issues.pageInfo.hasNextPage || !data.issues.pageInfo.endCursor) break;
    after = data.issues.pageInfo.endCursor;
  }
  return issues;
}

/** Create an issue and return it as Otto keeps it. */
export async function createLinearIssue(apiKey: string, input: Record<string, unknown>): Promise<CachedIssue> {
  const data = await linear<{ issueCreate: { success: boolean; issue: LinearIssueNode | null } }>(
    apiKey,
    `mutation($input: IssueCreateInput!) { issueCreate(input: $input) { success issue { ${ISSUE_FIELDS} } } }`,
    { input },
  );
  if (!data.issueCreate.success || !data.issueCreate.issue) throw new Error("Linear didn't create the issue");
  return toCachedIssue(data.issueCreate.issue);
}
