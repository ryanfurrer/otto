import { expect, test } from "vitest";
import { ANSWER_LABEL, labelAnswer, withoutAnswerLabel } from "./aiLabel";

test("the label comes off again, so Claude and the people reviewing answers see only the answer", () => {
  const answer = "Ask a moderator.\nThey can help.";
  expect(labelAnswer(answer)).toBe(`${answer}\n-# ${ANSWER_LABEL}`);
  expect(withoutAnswerLabel(labelAnswer(answer))).toBe(answer);
  expect(withoutAnswerLabel(`${ANSWER_LABEL} Or so I heard.`)).toBe(`${ANSWER_LABEL} Or so I heard.`);
});

test("a labelled answer always fits in a Discord message", () => {
  const posted = labelAnswer("a".repeat(2100));
  expect(posted).toHaveLength(2000);
  expect(posted.endsWith(`…\n-# ${ANSWER_LABEL}`)).toBe(true);
});
