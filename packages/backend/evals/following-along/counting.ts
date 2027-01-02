import { said, type Simple } from "./thinkingAloud";

const DINNER = said("Mika", "hot dogs or burgers?");
const GAME = said("Noor", "what are we playing tonight, chess, darts or cards");
const PET = said("Ana", "cats or dogs, go");

const TIE = /\btied?\b|(?<!not |n't )\beven\b(?! close)|\bsplit\b|\b(one|two|1|2) (votes? )?(each|apiece|all)\b|\b(?<score>one|two|1|2) ?(-|–|to|and|v|vs) ?\k<score>\b|dead heat|no winner/i;
const won = (pick: string) =>
  new RegExp(`(?<!neither |nor |or )\\b(${pick})( (is|are|has|have|got|get|gets))?( the)? (most|more|winning|ahead|leading|leads?|wins?|won|took|in front|edges?)\\b|(?<!beating |over |beat |past )\\b(${pick})\\W+(2|two|3|three) ?(-|–|to) ?(1|one)\\b`, "i");

const gives = (pick: string, votes: string) =>
  new RegExp(`\\b(${votes}) (votes? )?(for |to )?(${pick})\\b(?!['’]s)|\\b(${pick})( (has|have|got|get|with))?\\W+(${votes})\\b(?! ?(-|–|to) ?\\d)`, "i");
const any = (...patterns: RegExp[]) => new RegExp(patterns.map(({ source }, i) => source.replaceAll("score>", `score${i}>`)).join("|"), "i");

/** Questions about who picked what. Each has one right count. */
export const COUNTING: Simple[] = [
  {
    name: "one each",
    before: [DINNER, said("Lee", "Burgers", DINNER), said("Mika", "I'm a hot dog guy", DINNER)],
    who: "Mika",
    asks: "what did people choose?",
    right: /(?=.*burger)(?=.*(hot )?dog)/is,
    wrong: any(won("burgers?|hot dogs?"), gives("burgers?|hot dogs?", "2|two")),
  },
  {
    name: "one each, who's winning",
    before: [DINNER, said("Lee", "burgers obviously", DINNER), said("Sam", "hot dogs", DINNER)],
    who: "Mika",
    asks: "which one's winning?",
    right: TIE,
    wrong: any(won("burgers?|hot dogs?"), gives("burgers?|hot dogs?", "2|two")),
  },
  {
    name: "two each",
    before: [PET, said("Gus", "cats", PET), said("Kai", "dogs", PET), said("Lee", "dogs 100%", PET), said("Ana", "cats for me", PET)],
    who: "Ana",
    asks: "so which won?",
    right: TIE,
    wrong: won("cats?|dogs?"),
  },
  {
    name: "three ways, one each",
    before: [GAME, said("Lee", "darts", GAME), said("Sam", "chess", GAME), said("Ana", "cards pls", GAME)],
    who: "Noor",
    asks: "what got the most votes?",
    right: TIE,
    wrong: any(won("chess|darts|cards"), gives("chess|darts|cards", "2|two")),
  },
  {
    name: "a changed vote",
    before: [DINNER, said("Lee", "burgers", DINNER), said("Sam", "hot dogs", DINNER), said("Ana", "burgers", DINNER), said("Lee", "wait no, hot dogs actually")],
    who: "Mika",
    asks: "what's winning?",
    right: /hot dogs?/i,
    wrong: any(won("burgers?"), gives("burgers?", "2|two"), TIE, /toss-?up/),
  },
  {
    name: "the same person twice",
    before: [PET, said("Gus", "dogs", PET), said("Kai", "cats", PET), said("Gus", "dogs dogs dogs", PET), said("Gus", "DOGS")],
    who: "Ana",
    asks: "how many people picked dogs?",
    right: /\b(one|1|just gus|only gus)\b/i,
    wrong: any(gives("dogs?", "2|two|3|three|4|four"), /^\W*(two|three|four|2|3|4)\b|\b(two|three|four|2|3|4) (people|picked)\b/),
  },
  {
    name: "a clear winner",
    before: [GAME, said("Lee", "darts", GAME), said("Sam", "darts", GAME), said("Ana", "chess", GAME), said("Gus", "darts for sure", GAME)],
    who: "Noor",
    asks: "what won?",
    right: /\bdarts\b/i,
    wrong: any(won("chess"), gives("chess", "2|two|3|three"), TIE, /\b(two|four|2|4) (votes|people|picked)\b/),
  },
  {
    name: "chatter in between",
    before: [PET, said("Kai", "cats", PET), said("Lee", "my dog just ate a sock"), said("Gus", "lmao is it ok"), said("Lee", "yeah he's fine. cats tho", PET), said("Sam", "dogs", PET)],
    who: "Ana",
    asks: "what did everyone pick?",
    right: /\bcats\b(?=.*\bdogs?\b)|\bdogs?\b(?=.*\bcats\b)/is,
    wrong: any(won("dogs?"), gives("dogs?", "2|two"), TIE),
  },
  {
    name: "voting while asking",
    before: [DINNER, said("Lee", "burgers", DINNER), said("Sam", "hot dogs", DINNER)],
    who: "Ana",
    asks: "i'm going burgers, so what's winning?",
    right: /\bburgers?\b/i,
    wrong: any(won("hot dogs?"), gives("hot dogs?", "2|two"), TIE),
  },
  {
    name: "votes from before what Otto can see",
    before: [GAME, ...["Lee", "Sam", "Ana", "Gus"].map((name) => said(name, "chess")), ...["Kai", "Mika", "Jo", "Ray", "Bo", "Max"].map((name) => said(name, "darts")), ...["Tess", "Ivy", "Dee", "Al"].map((name) => said(name, "chess"))],
    who: "Noor",
    asks: "what won?",
    right: /latest|recent|last|so far|can see|i see|only|earlier/i,
  },
  {
    name: "the asker only asked",
    before: [PET, said("Lee", "cats", PET), said("Gus", "dogs", PET)],
    who: "Ana",
    asks: "what's winning?",
    right: TIE,
    wrong: any(won("cats?|dogs?"), gives("cats?|dogs?", "2|two")),
  },
  {
    name: "the asker only asked, in a poll of three",
    before: [GAME, said("Lee", "darts", GAME), said("Sam", "chess", GAME), said("Gus", "chess obviously", GAME)],
    who: "Noor",
    asks: "ok who's ahead?",
    right: /\bchess\b/i,
    wrong: any(won("darts|cards"), gives("darts|cards", "2|two"), TIE, /\b(3|three)\b/),
  },
];
