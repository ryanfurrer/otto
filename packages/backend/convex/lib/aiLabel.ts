/**
 * The line that says AI wrote something Otto posted. No imports: safe to use
 * from the bot.
 */
const byClaude = (what: string) => `${what} by Claude. It can get things wrong.`;

export const SUMMARY_LABEL = byClaude("AI summary");
export const ANSWER_LABEL = byClaude("AI answer");

const MESSAGE_MAX = 2000;
const LABEL_LINE = `\n-# ${ANSWER_LABEL}`;
/** Under a line AI wrote to join in on a chat. Shorter: it's a remark, not an answer to rely on. */
const REPLY_LABEL_LINE = "\n-# Written by AI";

/** An AI answer with its label in small text underneath, short enough for one Discord message. */
export const labelAnswer = (text: string) => withLabel(text, LABEL_LINE);

/** A line AI wrote to join in on a chat, with its label. */
export const labelChatLine = (text: string) => withLabel(text, REPLY_LABEL_LINE);

/** Whether Otto said this joining in on a chat, going by its label. */
export const isChatLine = (text: string) => text.endsWith(REPLY_LABEL_LINE);

/** Whether AI wrote this as an answer or a chat line, going by its label. */
export const isWrittenByAi = (text: string) => withoutAnswerLabel(text) !== text;

function withLabel(text: string, label: string) {
  const room = MESSAGE_MAX - label.length;
  return (text.length > room ? `${text.slice(0, room - 1).trimEnd()}…` : text) + label;
}

/** What Claude wrote, without the label. Any other text comes back as it is. */
export function withoutAnswerLabel(text: string) {
  const label = [LABEL_LINE, REPLY_LABEL_LINE].find((line) => text.endsWith(line));
  return label ? text.slice(0, -label.length) : text;
}
