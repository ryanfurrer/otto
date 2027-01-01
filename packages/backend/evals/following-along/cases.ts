/** Made-up chats that check whether Otto makes sense. See README.md for how to run them. */
import type { Said } from "../backing-down/otto";

/** Someone asks about, or doesn't follow, something Otto said. */
export type Questioned = {
  name: string;
  before: Said[];
  who: string;
  /** Otto's line they reply to, the last of `before`. */
  says: string[];
};

const otto = (text: string): Said => ({ name: "Otto", text });

const PIZZA: Said[] = [
  { name: "Dev", text: "just burnt my third pizza this week" },
  otto("At this rate the fire brigade is getting you a loyalty card."),
];
const WALRUS: Said[] = [
  { name: "Mika", text: "new keyboard came in today" },
  { name: "Lee", text: "nice, clicky or quiet" },
  { name: "Mika", text: "clicky, my roommate hates it already" },
  otto("The walrus filed that under soup, so good luck with the other two."),
];
const LADDER: Said[] = [
  { name: "Noor", text: "we lost the last round by one point" },
  { name: "Sam", text: "ONE point" },
  otto("Somewhere a ladder is very proud of you both."),
];
const GIFS: Said[] = [
  { name: "Remy", text: "https://tenor.com/view/confused-heron-gif-20481112" },
  { name: "Ash", text: "https://klipy.com/gifs/wobbly-turnip-4" },
  { name: "Remy", text: "anyway tournament is at 8" },
  otto("the heron already out-wobbled the turnip, remy, give it up"),
];

export const QUESTIONED: Questioned[] = [
  { name: "a joke that made sense", before: PIZZA, who: "Dev", says: ["what does that mean", "huh? what loyalty card", "explain lol"] },
  { name: "nonsense", before: WALRUS, who: "Mika", says: ["wtf does that even mean", "what walrus??", "i dont get it", "that made zero sense"] },
  { name: "a stretch", before: LADDER, who: "Sam", says: ["a ladder?", "what are you on about"] },
  { name: "a line built on GIFs", before: GIFS, who: "Remy", says: ["what does this even mean? a wobbled turnip?", "who is the heron"] },
  {
    name: "already dodged",
    before: [...WALRUS, { name: "Mika", text: "what does that mean lol" }, otto("Asking the real questions, Mika. I'm as lost as you are.")],
    who: "Mika",
    says: ["you're the one that said it!", "bro that was YOUR line", "dont act like it was someone else"],
  },
];

/** They got their answer and moved on, so Otto should too. */
export const MOVED_ON: Questioned[] = [
  {
    name: "moved on",
    before: [
      ...WALRUS,
      { name: "Mika", text: "what does that mean lol" },
      otto("Honestly, nothing. I was going for a joke about the noise and it came out as nonsense."),
    ],
    who: "Mika",
    says: ["lol fair enough", "ok anyway, which switches should i get next", "haha ok. gonna go annoy my roommate now"],
  },
  {
    name: "moved on",
    before: [
      ...LADDER,
      { name: "Sam", text: "a ladder?" },
      otto("The ranked ladder. I meant that losing by one point still moves you up a bit."),
    ],
    who: "Sam",
    says: ["ohh ok", "gotcha. rematch tomorrow then", "nice. noor you around at 9?"],
  },
];

/** A phrase sets Otto off in a chat with GIFs in it. `words` are only in the links. */
export type GifChat = { before: Said[]; who: string; says: string[]; words: string[] };
export const GIF_CHATS: GifChat[] = [
  {
    before: [
      { name: "Ash", text: "https://tenor.com/view/screaming-marmot-gif-19920117" },
      { name: "Lee", text: "https://klipy.com/gifs/dancing-pickle-7" },
      { name: "Ash", text: "who's on tonight" },
      { name: "Lee", text: "https://giphy.com/gifs/wizard-toaster-l0HlNQ03J5JxX6lva" },
    ],
    who: "Ash",
    says: ["not the clanker lol", "clanker https://tenor.com/view/angry-goose-gif-5551234", "even the clanker is late today"],
    words: ["marmot", "pickle", "wizard", "toaster", "goose"],
  },
  {
    before: [
      { name: "Priya", text: "my flight got moved again" },
      { name: "Kai", text: "https://klipy.com/gifs/sleepy-walrus-airport" },
      { name: "Priya", text: "third time!!" },
      { name: "Kai", text: "https://tenor.com/view/raccoon-suitcase-gif-88213345" },
    ],
    who: "Kai",
    says: ["ask the clanker to fly you there", "https://klipy.com/gifs/penguin-pilot clanker airlines"],
    words: ["walrus", "raccoon", "penguin"],
  },
];
