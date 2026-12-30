/**
 * The line that says AI wrote something Otto posted. No imports: safe to use
 * from the bot.
 */
const byClaude = (what: string) => `${what} by Claude. It can get things wrong.`;

export const SUMMARY_LABEL = byClaude("AI summary");
export const ANSWER_LABEL = byClaude("AI answer");

const MESSAGE_MAX = 2000;
const LABEL_LINE = `\n-# ${ANSWER_LABEL}`;

/** An AI answer with its label in small text underneath, short enough for one Discord message. */
export function labelAnswer(text: string) {
  const room = MESSAGE_MAX - LABEL_LINE.length;
  return (text.length > room ? `${text.slice(0, room - 1).trimEnd()}…` : text) + LABEL_LINE;
}

/** What Claude wrote, without the label. Any other text comes back as it is. */
export function withoutAnswerLabel(text: string) {
  return text.endsWith(LABEL_LINE) ? text.slice(0, -LABEL_LINE.length) : text;
}
