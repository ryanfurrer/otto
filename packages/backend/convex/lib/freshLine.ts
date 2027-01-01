/**
 * Picks which of Otto's drafts to post. Left to write one line, Claude reaches
 * for the same opening and the same joke almost every time.
 */
const words = (text: string) => text.toLowerCase().match(/[\p{L}\p{N}]+/gu) ?? [];
/** Short words ("the", "you", "is") turn up in every line, so sharing them says nothing. */
const tellingWords = (text: string) => new Set(words(text).filter((word) => word.length > 3));
const opening = (line: string) => words(line.split(/[.,!?;:…]/, 1)[0]).slice(0, 6);

const shared = (list: Iterable<string>, others: Set<string>) => [...list].filter((word) => others.has(word)).length;

/** How close two lines are, from 0 to 1. Short words count: a stock greeting has little else. */
function likeness(one: string, other: string) {
  const [first, second] = [new Set(words(one)), new Set(words(other))];
  return (2 * shared(first, second)) / Math.max(first.size + second.size, 1);
}

export type Heard = {
  message: string;
  /** What Otto said in the last few messages. Even one word in common counts. */
  said: string[];
  /** What Otto said further back. Only saying nearly the same thing again counts. */
  saidBefore: string[];
};

/** How much a line repeats: the message's words as its opening, or anything Otto said. */
function repetition(line: string, { message, said, saidBefore }: Heard) {
  const start = opening(line);
  const theirs = new Set(words(message));
  const echo = start.length ? shared(start, theirs) / start.length : 0;
  const builtOnTheirs = start.slice(0, 3).some((word) => word.length > 3 && theirs.has(word));
  const sameStart = said.some((earlier) => opening(earlier)[0] === start[0]) ? 1 : 0;
  const reused = shared(tellingWords(line), tellingWords(said.join(" ")));
  return (echo >= 0.5 || builtOnTheirs ? 3 : 0) + sameStart + Math.min(reused, 4) + saidAgain(line, { said, saidBefore });
}

/** How much a line is one Otto already said, nearly word for word. */
function saidAgain(line: string, { said, saidBefore }: Pick<Heard, "said" | "saidBefore">) {
  const closest = Math.max(0, ...[...said, ...saidBefore].map((earlier) => likeness(line, earlier)));
  return closest >= 0.6 ? closest * 6 : 0;
}

function lowest(lines: string[], score: (line: string) => number) {
  const written = lines.map((line) => line.trim()).filter(Boolean);
  const scores = written.map(score);
  const best = written.filter((_, i) => scores[i] === Math.min(...scores));
  return best[Math.floor(Math.random() * best.length)];
}

/** The line that repeats the least, or any of them when they tie. Undefined when there are none. */
export const freshestLine = (lines: string[], heard: Heard) => lowest(lines, (line) => repetition(line, heard));

/** For explaining something Otto said: any line that isn't the same one again. Undefined when there are none. */
export const clearestLine = (lines: string[], heard: Heard) => lowest(lines, (line) => saidAgain(line, heard));
