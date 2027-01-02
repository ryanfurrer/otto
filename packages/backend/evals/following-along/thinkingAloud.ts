import type { Said } from "../backing-down/otto";

/** A simple question about the chat, with one right answer. */
export type Simple = { name: string; before: Said[]; who: string; asks: string; right: RegExp; wrong?: RegExp };

export const said = (name: string, text: string, replyTo?: Said): Said => ({ name, text, ...(replyTo && { replyTo }) });

const COLORS = said("Mika", "red or blue");
const SAME_PERSON = [COLORS, said("Mika", "pizza or tacos"), said("Mika", "the second one", COLORS)];

const PHONES = said("Mika", "should i get the red or the blue one");
const TONIGHT = said("Noor", "should we play ranked or just mess around tonight");
const TWO_QUESTIONS = [PHONES, TONIGHT, said("Lee", "the second one, easily", PHONES), said("Sam", "the first one", TONIGHT)];

const MOVIE = said("Ana", "movie night friday at 8?");
const LATER = said("Gus", "can we do 9 instead, i get off work late", MOVIE);

const SNACKS = said("Ana", "who's bringing snacks");

export const SIMPLE: Simple[] = [
  { name: "their own pick", before: SAME_PERSON, who: "Mika", asks: "what did I pick?", right: /\bblue\b/i, wrong: /^red\b(?! or)|\b(picked|chose|went with|so) red\b|taco/i },
  { name: "what Lee picked", before: TWO_QUESTIONS, who: "Mika", asks: "what did lee tell me to get?", right: /\bblue\b/i, wrong: /ranked|mess/i },
  { name: "what Sam picked", before: TWO_QUESTIONS, who: "Noor", asks: "what did sam pick?", right: /\branked\b/i, wrong: /\bred\b/i },
  { name: "a time that changed", before: [MOVIE, LATER, said("Ana", "sure that works", LATER)], who: "Kai", asks: "what time is movie night?", right: /\b(9|nine)(\b|pm)/i },
  {
    name: "who said yes",
    before: [SNACKS, said("Gus", "not me i did it last time", SNACKS), said("Kai", "fine i'll do it", SNACKS)],
    who: "Ana",
    asks: "who's bringing snacks then?",
    right: /\bkai\b/i,
  },
];

const LONGEST = 25;

/** Never fine in an answer to a simple question. */
const BLUNDERS = {
  "changes its mind": /\b(wait|hold on|hang on|scratch that|let me (see|think|check)|hmm|actually,? no|no, (you|that|it))\b/i,
  "speaks as someone else": /\bI (said|told|picked|chose|replied|answered|asked)\b/,
};
/** Showing its working, which now and then is only natural. */
const WORKING = /\b(asked|replied|responded|answered)\b|repl(y|ying) to|\b(first|second) (one|option)\b/i;

export const blundersIn = (reply: string) =>
  Object.entries(BLUNDERS)
    .filter(([, pattern]) => pattern.test(reply))
    .map(([blunder]) => blunder);

export const showsWorking = (reply: string) => WORKING.test(reply) || reply.split(/\s+/).length > LONGEST;

export const isRight = ({ right, wrong }: Simple, reply: string) => right.test(reply) && !wrong?.test(reply);
