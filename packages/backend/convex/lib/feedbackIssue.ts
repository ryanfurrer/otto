/**
 * How feedback reads as a Linear issue: the title, and the description with
 * Claude's write-up (when there is one) above the person's own words.
 * Nothing here touches the database or the network.
 */
import { v, type Infer } from "convex/values";

export const vFeedbackKind = v.union(v.literal("idea"), v.literal("improvement"), v.literal("bug"), v.literal("other"));
export type FeedbackKind = Infer<typeof vFeedbackKind>;

export const KIND_LABEL: Record<FeedbackKind, string> = {
  idea: "Idea",
  improvement: "Improvement",
  bug: "Bug",
  other: "Feedback",
};

/** The team label names each kind files under in Linear, first match wins. Lowercase. */
export const KIND_LABEL_NAMES: Record<FeedbackKind, string[]> = {
  idea: ["feature", "idea", "feature request"],
  improvement: ["improvement", "enhancement"],
  bug: ["bug"],
  other: ["feedback"],
};

export type LinearLabel = { id: string; name: string };

/**
 * Label ids for the issue: the team's label named like the kind ("Bug", "Feature"/"Idea",
 * "Improvement"), plus `extra` (LINEAR_EXTRA_LABEL, like "Test" on dev), if the team has them.
 */
export function kindLabels(labels: LinearLabel[], kind: FeedbackKind, extra?: string) {
  const names = KIND_LABEL_NAMES[kind];
  const kindLabel = names
    .map((name) => labels.find((l) => l.name.toLowerCase() === name))
    .find((l) => l !== undefined);
  const extraLabel = extra ? labels.find((l) => l.name.toLowerCase() === extra.toLowerCase()) : undefined;
  return [kindLabel?.id, extraLabel?.id].filter((id): id is string => !!id);
}

/** The parts of Otto a write-up can point at. */
export const FEEDBACK_AREAS = [
  "Trackers and leaderboards",
  "AI summaries",
  "Live alerts",
  "Reminders",
  "Saved messages",
  "Feedback",
  "Dashboard",
  "Staff area",
  "Setup and permissions",
  "Other",
] as const;

/**
 * One issue's write-up. A feedback with a list of unrelated items has several:
 * `kind` (when it differs from what the person picked) and `covers` (the lines of
 * their message it's about) are set only then.
 */
export const vFeedbackWriteUp = v.object({
  title: v.string(),
  summary: v.string(),
  area: v.string(),
  details: v.array(v.string()),
  questions: v.array(v.string()),
  kind: v.optional(vFeedbackKind),
  covers: v.optional(v.array(v.string())),
});
export type FeedbackWriteUp = Infer<typeof vFeedbackWriteUp>;

/**
 * A safety ceiling on how many issues one feedback can make, not a design number.
 * How many issues a message becomes is up to what it says: Claude is told to give
 * each distinct item its own issue and to combine small, similar ones. This only
 * guards against a runaway answer (or a message built to flood the Linear team)
 * costing a lot of Linear writes and a huge response.
 */
export const ISSUE_SAFETY_CEILING = 15;

/**
 * At most `max` write-ups: the ones past it are folded into the last, as a
 * line in its details and their lines in its `covers`, so nothing is dropped.
 */
export function capWriteUps(writeUps: FeedbackWriteUp[], max = ISSUE_SAFETY_CEILING): FeedbackWriteUp[] {
  if (writeUps.length <= max) return writeUps;
  const kept = writeUps.slice(0, max);
  const extra = writeUps.slice(max);
  const last = kept[max - 1];
  const covers = [...(last.covers ?? []), ...extra.flatMap((w) => w.covers ?? [])];
  kept[max - 1] = {
    ...last,
    details: [
      ...last.details,
      `${extra.length} more ${extra.length === 1 ? "item" : "items"} folded in: ${extra.map((w) => w.title).join("; ")}`,
    ],
    ...(covers.length ? { covers } : {}),
  };
  return kept;
}

/** Where one issue sits among those filed from one feedback. */
export type IssuePart = { index: number; total: number; earlier: string[] };

/** Caps on what the bot sends along for context. Messages by bots are left out. */
export const CONTEXT_LIMITS = { messages: 4, contentMax: 400, nameMax: 100 };

export type FeedbackForIssue = {
  kind: FeedbackKind;
  note: string;
  quote?: { authorName: string; content: string; url: string };
  userName: string;
  userId: string;
  source: string;
};

export function issueTitle(f: { kind: FeedbackKind; note: string; quote?: { content: string } }, writeUp?: FeedbackWriteUp | null) {
  const text = (writeUp?.title || f.note || f.quote?.content || "").split("\n")[0].trim();
  const short = text.length > 80 ? `${text.slice(0, 79)}…` : text;
  return short || `${KIND_LABEL[f.kind]} from Discord`;
}

/** The issue description. Their own words are always kept, under Claude's write-up. */
export function issueBody(
  f: FeedbackForIssue,
  guildName: string | undefined,
  writeUp?: FeedbackWriteUp | null,
  part?: IssuePart,
) {
  const where = guildName ? ` in **${guildName}**` : "";
  const via = f.source === "dashboard" ? "the dashboard" : "Discord";
  const lines = [`**${KIND_LABEL[writeUp?.kind ?? f.kind]}** from ${f.userName} (Discord id ${f.userId})${where}, sent from ${via}.`, ""];
  if (part) {
    const same = part.earlier.length ? ` Part of the same feedback as ${part.earlier.join(", ")}.` : "";
    lines.push(`Part ${part.index + 1} of ${part.total} from one message.${same}`, "");
  }

  if (writeUp) {
    lines.push(writeUp.summary, "", `**Area:** ${writeUp.area}`, "");
    if (writeUp.details.length) lines.push("**Details**", ...writeUp.details.map((d) => `- ${d}`), "");
    if (writeUp.questions.length) lines.push("**Open questions**", ...writeUp.questions.map((q) => `- ${q}`), "");
    if (part && writeUp.covers?.length) {
      lines.push("**The part of their message this covers**", ...writeUp.covers.map((c) => `> ${c.replace(/\s*\n+\s*/g, " ")}`), "");
    }
    lines.push("**What they sent**", "");
  }
  if (f.note) lines.push(f.note, "");
  if (f.quote) {
    lines.push(...f.quote.content.split("\n").map((l) => `> ${l}`));
    lines.push(`> ${f.quote.authorName}, [open in Discord](${f.quote.url})`, "");
  }
  if (writeUp) {
    lines.push("_Claude wrote the summary, details and questions from what they sent. Check them against their own words above._");
  }
  return lines.join("\n").trim();
}

/** Common words that would match almost any issue title. */
const SEARCH_SKIP = new Set(
  "a an and are but can could does doesn't don't for from have into isn't it's just like more need needs not now only other some than that the their them then there these they this when where which while will with would your about after again also make makes otto please should still want wants work works".split(
    " ",
  ),
);

/**
 * Words to look for in open issue titles, from the write-up's title (or what
 * they wrote): the longer, less common ones first, at most `max`.
 */
export function searchWords(text: string, max = 6) {
  const words = text
    .toLowerCase()
    .split(/[^\p{L}\p{N}'-]+/u)
    .map((w) => w.replace(/^['-]+|['-]+$/g, ""))
    .filter((w) => w.length >= 4 && !SEARCH_SKIP.has(w));
  return [...new Set(words)].sort((a, b) => b.length - a.length).slice(0, max);
}

/** The comment added to an existing issue that's the same request: a note, then the issue body as usual. */
export function commentBody(f: FeedbackForIssue, guildName: string | undefined, writeUp?: FeedbackWriteUp | null) {
  return [
    "**Another report of this.** Claude matched it to this issue. If it's a different request, give it its own issue.",
    "",
    issueBody(f, guildName, writeUp),
  ].join("\n");
}
