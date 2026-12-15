/**
 * How a summary looks in Discord, as raw API JSON. Shared by the bot (replies
 * to /summarize) and Convex (scheduled summaries), so both look the same. No
 * imports: safe to use from the bot.
 */

export type SummaryForEmbed = {
  overview: string;
  topics: { title: string; summary: string; links: string[] }[];
  messageCount: number;
  capped: boolean;
  firstAt: number;
  lastAt: number;
  firstUrl: string;
};

export const SUMMARY_COLOR = 0x8e7ab5;

function plural(n: number, word: string) {
  return `${n.toLocaleString("en-US")} ${word}${n === 1 ? "" : "s"}`;
}

export function summaryEmbed(
  summary: SummaryForEmbed,
  channelId: string,
  {
    title = "Summary",
    /** What the cap note says was kept when the range had too many messages. */
    kept = "latest",
    maxMessages,
  }: { title?: string; kept?: "first" | "latest"; maxMessages: number },
) {
  const first = Math.floor(summary.firstAt / 1000);
  const last = Math.floor(summary.lastAt / 1000);
  const capNote = summary.capped ? ` (only the ${kept} ${maxMessages}, the most one summary reads)` : "";
  const scope = `-# ${plural(summary.messageCount, "message")} in <#${channelId}>, from <t:${first}:R> to <t:${last}:R>${capNote}`;
  return {
    color: SUMMARY_COLOR,
    title,
    url: summary.firstUrl,
    description: `${summary.overview}\n\n${scope}`.slice(0, 4096),
    fields: summary.topics.map((topic) => ({
      name: topic.title.slice(0, 256) || "Topic",
      value: (
        topic.summary +
        (topic.links.length ? `\nJump: ${topic.links.map((url, i) => `[${i + 1}](${url})`).join(", ")}` : "")
      ).slice(0, 1024),
    })),
    footer: { text: "AI summary by Claude. It can get things wrong." },
  };
}

/** A row with a link button to the first summarized message. */
export function summaryLinkRow(firstUrl: string) {
  return {
    type: 1,
    components: [{ type: 2, style: 5, label: "Go to the first message", url: firstUrl }],
  } as const;
}
