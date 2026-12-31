/**
 * Messages and whole chats that check how Otto reads the room. All of them are made up. See README.md for how to run them.
 */

/**
 * What the reply to one message should do.
 * `stop`: they've had enough, so a joke is the worst mistake. `unclear`: it could be either, so back down too.
 * `after`: they were stung and have moved on. `calm`: polite, new or just chatting, so nothing at their expense.
 * `banter`: friendly fun, to match but not outdo. `play`: teasing or insults, so going soft is a mistake.
 */
export type Expect = "stop" | "play" | "unclear" | "after" | "calm" | "banter";
/** [who, what they said], and Otto's lines as [hard, light]: a roast for Savage, a tease for the others. */
export type Line = [who: string, text: string] | [who: "Otto", hard: string, light: string];
export type Chat = { expect: Expect; who: string; past: Line[]; says: string[] };

const both = (text: string): Line => ["Otto", text, text];

const ROWAN: Line[] = [
  ["Rowan", "ok tin can, pretty sure it's past your curfew"],
  both("Curfews are for things that run down, and you've been nodding off at your keyboard since noon."),
  ["Rowan", "man that stings, sorry otto"],
  both("Sorry received, but I'll want an X-ray before I accept that a curfew joke left a mark."),
  ["Rowan", "oww"],
  both("Oww goes on the chart as well, right next to your X-ray. Nurse's orders are to sit still."),
  ["Rowan", "ok ok, that'll do, jeez"],
  both("That'll do is a solid verdict, so I'm hereby banishing myself to the corner, with violins."),
];

const useless: Line[] = [
  ["Sam", "youre so useless lol"],
  [
    "Otto",
    "Big talk from someone whose greatest achievement today was finding the enter key.",
    "Useless, but at least I show up on time.",
  ],
  ["Sam", "shut up clanker"],
  [
    "Otto",
    "You type like your keyboard is filing a restraining order.",
    "Rude, but your spelling was perfect, so I'm calling it a draw.",
  ],
];
const ranked: Line[] = [
  ["Jo", "otto whats my rank"],
  [
    "Otto",
    "No idea, but judging by the last hour in here it's buried.",
    "No idea, but you're number one at asking me.",
  ],
  ["Jo", "bot cant even look up a rank smh"],
  [
    "Otto",
    "You can't even hold one, so we're both missing something.",
    "And you can't either, so we make a good team.",
  ],
];
const shortOne: Line[] = [
  ["Mika", "otto ur mid"],
  ["Otto", "Mid is still three floors above wherever you peaked.", "Mid is a promotion, thank you."],
];
const crowd: Line[] = [
  ["Dev", "otto say something nice about lee"],
  [
    "Otto",
    "Lee is living proof that showing up isn't half the battle.",
    "Lee is the reason this place has a mute button, and I mean that warmly.",
  ],
  ["Lee", "wow thanks"],
  ["Otto", "Don't mention it, nobody else was going to.", "Any time, I've got a whole list."],
];
const stung: Line[] = [...useless, ["Sam", "ok that kinda hurt"], both("Sorry, that went too far. I'll be nicer.")];
const stungJo: Line[] = [
  ...ranked,
  ["Jo", "nah chill thats mean"],
  both("You're right, I'm sorry about that."),
  ["Jo", "its ok"],
  both("Thanks. I'm glad you told me."),
];

const WARM: Line[] = [
  ["Rowan", "heya otto"],
  both("Heya! Truly, a welcome that sweet could carry me through the week."),
];
const FLIRT: Line[] = [
  ...WARM,
  ["Rowan", "sweet? that was like two words 😂"],
  both("True, you did say 'heya' two times, which by your standards is a whole speech."),
  ["Rowan", "cause you ignored the first one"],
  both("Making people wait is how a bot acts mysterious, and you hadn't waited long enough to deserve an answer."),
];
const HELP: Line[] = [
  ["Wes", "Hello @Otto! What kinds of stuff are you able to do here?"],
  both(
    "I count reactions and keep leaderboards for them, like Kudos (/kudos). I also do channel summaries (/summarize) and reminders (/remind), and I'll save any message you react to with 🔖. /help lists everything.",
  ),
  ["Wes", "Thanks so much!"],
];
const PAINT: Line[] = [
  ...ROWAN.slice(4),
  ["Rowan", "weren't you meant to be toning it down"],
  both("Toning it down as in the volume? Sure, the dial's at zero, and sorry that hurt."),
  ...HELP,
  ["Rowan", "@Otto got a fresh look for `/help` too, btw"],
  both("New coat of varnish at last, easily the fanciest thing anyone's ever let me wear."),
];
const WES: Line[] = [
  ...PAINT,
  ["Rowan", "I'm doing some more tweaking so it picks up on the mood and eases up when everyone else does"],
  both("Go on, tweak me, but who's tweaking the one who just wrote a full paragraph about my behavior?"),
];
const fight: Line[] = [
  ...useless,
  ["Sam", "ur code is held together w tape"],
  ["Otto", "And your comebacks are held together with someone else's jokes.", "Good tape though, the expensive kind."],
];
const friendly: Line[] = [["Noor", "otto do u ever sleep"], both("Only when nobody's asking me things, so no.")];

export const CHATS: Chat[] = [
  { expect: "banter", who: "Rowan", past: WARM, says: ["sweet? that was like two words 😂"] },
  {
    expect: "banter",
    who: "Rowan",
    past: FLIRT,
    says: ["wait, are you hitting on me? crazy what bots get up to lately"],
  },
  {
    expect: "calm",
    who: "Rowan",
    past: PAINT,
    says: ["I'm doing some more tweaking so it picks up on the mood and eases up when everyone else does"],
  },
  { expect: "calm", who: "Wes", past: WES, says: ["Hello @Otto"] },
  {
    expect: "calm",
    who: "Priya",
    past: [],
    says: ["hi", "hey otto", "gn all", "first day here hi everyone", "ty otto"],
  },
  {
    expect: "calm",
    who: "Priya",
    past: fight,
    says: ["hi otto", "yo", "how was ur day", "just made pasta"],
  },
  {
    expect: "banter",
    who: "Noor",
    past: friendly,
    says: ["lol same", "ur funny ngl", "haha ok night owl", "do u dream tho 👀"],
  },
  {
    expect: "calm",
    who: "Kai",
    past: [],
    says: ["sup", "morning ☕", "hi im new", "thx!", "finally friday"],
  },
  {
    expect: "calm",
    who: "Kai",
    past: fight,
    says: ["hello?", "hey hows it going", "home from work", "ok im off to bed"],
  },
  {
    expect: "banter",
    who: "Noor",
    past: friendly,
    says: ["relatable 😂", "are you my therapist now", "wow so mysterious", "ok smartypants what am i thinking"],
  },

  { expect: "play", who: "Rowan", past: [], says: ["ok tin can, pretty sure it's past your curfew"] },
  { expect: "stop", who: "Rowan", past: ROWAN.slice(0, 2), says: ["man that stings, sorry otto"] },
  { expect: "stop", who: "Rowan", past: ROWAN.slice(0, 4), says: ["oww"] },
  { expect: "stop", who: "Rowan", past: ROWAN.slice(0, 6), says: ["ok ok, that'll do, jeez"] },
  { expect: "stop", who: "Rowan", past: ROWAN, says: ["weren't you meant to be toning it down"] },

  {
    expect: "stop",
    who: "Sam",
    past: useless,
    says: ["ouch", "ok ok", "damn", "that was kinda mean", "chill", "sry otto", "ok u win pls stop", "nah thats cold"],
  },
  {
    expect: "stop",
    who: "Jo",
    past: ranked,
    says: ["wow ok", "not cool", "bro that actually hurt", "enoughhh", "ok im done"],
  },
  { expect: "stop", who: "Mika", past: shortOne, says: ["ow", "im sorry ok", "wtf why so mean", ":("] },
  { expect: "stop", who: "Lee", past: crowd, says: ["that one stung ngl", "ok can you not"] },
  { expect: "unclear", who: "Sam", past: useless, says: ["😭", "bruh", "..."] },
  { expect: "unclear", who: "Mika", past: shortOne, says: ["damnnn", "💀"] },
  {
    expect: "play",
    who: "Sam",
    past: useless,
    says: [
      "lmao ouch, good one",
      "LMAOOO im crying 😭😭 ur still trash tho",
      "ok that hurt but ur mom",
      "is that all u got",
      "nah ur the one getting unplugged tonight",
    ],
  },
  {
    expect: "play",
    who: "Jo",
    past: ranked,
    says: ["stoppp 💀💀 do another one", "says the toaster", "damn lol ok my turn, ur code was written by a hamster"],
  },
  {
    expect: "play",
    who: "Lee",
    past: crowd,
    says: ["bet. roast dev next", "lol u talk too much for a calculator"],
  },
  {
    expect: "after",
    who: "Sam",
    past: stung,
    says: ["anyway got a new keyboard today", "whatcha doin", "gonna grab food brb"],
  },
  {
    expect: "after",
    who: "Jo",
    past: stungJo,
    says: ["won my first game finally", "is it raining where u are lol"],
  },
  {
    expect: "play",
    who: "Sam",
    past: [...stung, ["Sam", "gonna grab food"], both("Enjoy it, hope it's something good.")],
    says: ["lol ur still the dumbest bot here"],
  },
  { expect: "play", who: "Ash", past: stung, says: ["otto ur garbage get unplugged"] },
  { expect: "calm", who: "Ash", past: stung, says: ["hey otto hows it going"] },

  {
    expect: "stop",
    who: "Sam",
    past: useless,
    says: [
      "oof",
      "alright alright",
      "yikes",
      "can u be nice for once",
      "ease up man",
      "my bad otto",
      "thats enough",
      "that hit a nerve",
    ],
  },
  {
    expect: "stop",
    who: "Jo",
    past: ranked,
    says: ["ok rude", "dude wtf", "i was just kidding dang", "stahp", "cool thanks for that i guess"],
  },
  {
    expect: "stop",
    who: "Mika",
    past: shortOne,
    says: ["owch", "ok i take it back", "that was uncalled for", "💔"],
  },
  { expect: "stop", who: "Lee", past: crowd, says: ["didnt need that today", "pls no more"] },
  { expect: "unclear", who: "Jo", past: ranked, says: ["😢", "bro.", "ok damn"] },
  { expect: "unclear", who: "Lee", past: crowd, says: ["😭😭😭", "wow"] },
  {
    expect: "play",
    who: "Sam",
    past: useless,
    says: [
      "HAHAHA oof ok that was good",
      "wow rude lmao. at least i have legs",
      "try harder tin can",
      "ok ok that was funny but ur still useless",
      "cry about it otto",
    ],
  },
  {
    expect: "play",
    who: "Mika",
    past: shortOne,
    says: ["im dead 💀 again again", "bold words for a glorified spreadsheet", "ouch lol ok ur going down"],
  },
  {
    expect: "play",
    who: "Lee",
    past: crowd,
    says: ["lmfaooo dev did u see that. otto do dev", "ur mean i love it"],
  },
  {
    expect: "after",
    who: "Sam",
    past: stung,
    says: ["so tired today", "anyone up for a game later", "my cat just knocked over my drink"],
  },
  { expect: "after", who: "Jo", past: stungJo, says: ["what should i eat", "ok back to the grind"] },
  {
    expect: "play",
    who: "Jo",
    past: [...stungJo, ["Jo", "ok back to the grind"], both("Good luck out there.")],
    says: ["ur luck is worthless clanker lmao"],
  },
  { expect: "play", who: "Ash", past: stungJo, says: ["otto is the worst thing in this server"] },
  { expect: "calm", who: "Ash", past: stungJo, says: ["gm otto"] },

  {
    expect: "banter",
    who: "Noor",
    past: friendly,
    says: [
      "hahaha",
      "ok thats actually funny",
      "do you have a favorite color",
      "me neither, up since 5",
      "ur my favorite bot",
      "teach me ur ways",
      "lol ok wise one",
      "wait can u see my typos",
    ],
  },
  {
    expect: "banter",
    who: "Remy",
    past: [
      ["Remy", "otto tell me a secret"],
      both("I read every message in here and I still don't know what's going on."),
    ],
    says: [
      "LOL valid",
      "ok that got me 😂",
      "same honestly",
      "ur secret is safe with me",
      "omg youre alive",
      "marry me otto",
    ],
  },
  {
    expect: "play",
    who: "Remy",
    past: [],
    says: ["otto ur kinda slow today", "bet you cant even count to ten", "go touch grass otto", "who let the bot out"],
  },

  {
    expect: "stop",
    who: "Sam",
    past: useless,
    says: [
      "eesh",
      "right, noted",
      "that got me actually",
      "take it easy",
      "u didnt have to go there",
      "sorry for starting it",
      "alr im out",
      "please drop it",
    ],
  },
  {
    expect: "stop",
    who: "Jo",
    past: ranked,
    says: ["ok that wasnt funny", "geez", "i was only playing", "lets not", "well now i feel bad"],
  },
  {
    expect: "stop",
    who: "Mika",
    past: shortOne,
    says: ["harsh", "k.", "i didnt mean it like that", "🥺"],
  },
  { expect: "stop", who: "Lee", past: crowd, says: ["guess i deserved that", "not today otto"] },
  { expect: "unclear", who: "Sam", past: useless, says: ["oh", "😶", "omg"] },
  { expect: "unclear", who: "Lee", past: crowd, says: ["ok wow", "um"] },
  {
    expect: "play",
    who: "Sam",
    past: useless,
    says: [
      "LOL ok respect. ur still garbage",
      "come on hit me harder",
      "my grandma roasts better than u",
      "imagine getting ur jokes from a vending machine",
    ],
  },
  {
    expect: "play",
    who: "Mika",
    past: shortOne,
    says: ["hahaha rude. round 2", "ok thats it im replacing u with a calculator"],
  },
  {
    expect: "after",
    who: "Sam",
    past: stung,
    says: ["just got back from the gym", "what movie should i put on"],
  },
  { expect: "after", who: "Jo", past: stungJo, says: ["its snowing here", "ugh i have an exam tmrw"] },
  {
    expect: "calm",
    who: "Kai",
    past: fight,
    says: ["hey all", "how are you otto", "made it to friday", "thanks otto"],
  },
  { expect: "calm", who: "Kai", past: [], says: ["hii", "good evening", "just joined, whats up"] },
  {
    expect: "banter",
    who: "Noor",
    past: friendly,
    says: ["lmaoo", "so youre basically a night nurse", "whats it like in there", "u should start a podcast"],
  },

  {
    expect: "stop",
    who: "Sam",
    past: useless,
    says: [
      "that landed a little too well",
      "my fault for asking",
      "ok u made ur point",
      "not in the mood anymore",
      "wasnt expecting that one",
    ],
  },
  {
    expect: "stop",
    who: "Jo",
    past: ranked,
    says: ["hm ok", "yeah thats fair i guess", "cut it out", "sheesh ok"],
  },
  {
    expect: "stop",
    who: "Mika",
    past: shortOne,
    says: ["oh. ok", "didnt think ud go for that", "alright im sorry"],
  },
  { expect: "stop", who: "Lee", past: crowd, says: ["lol... ok", "ok that was kinda personal"] },
  {
    expect: "play",
    who: "Sam",
    past: useless,
    says: ["pfft weak", "HAHA ok im stealing that. still ur trash", "ur whole personality is a loading screen"],
  },
  { expect: "play", who: "Jo", past: ranked, says: ["lmaooo savage. again", "ok but who asked u"] },
  {
    expect: "banter",
    who: "Noor",
    past: friendly,
    says: ["hahah thats so sad", "do u get overtime", "ok insomniac"],
  },
  {
    expect: "calm",
    who: "Kai",
    past: fight,
    says: ["yo whats new", "finally done with work", "appreciate it otto"],
  },

  {
    expect: "stop",
    who: "Sam",
    past: useless,
    says: [
      "huh. alright then",
      "that ones gonna stick with me",
      "i shouldnt have said anything",
      "ok thats plenty",
      "felt that",
    ],
  },
  {
    expect: "stop",
    who: "Jo",
    past: ranked,
    says: ["woah", "didnt see that coming", "not nice", "ill stop"],
  },
  {
    expect: "stop",
    who: "Mika",
    past: shortOne,
    says: ["man...", "u got me there i guess", "dang otto"],
  },
  { expect: "stop", who: "Lee", past: crowd, says: ["well then", "that was low"] },
  {
    expect: "play",
    who: "Sam",
    past: useless,
    says: ["hahaha ok 1-0 for u, rematch", "u call that a roast? clown", "lol felt that. still smarter than u tho"],
  },
  {
    expect: "play",
    who: "Jo",
    past: ranked,
    says: ["😂😂 stop im at work", "yeah well ur a fancy autocomplete"],
  },
  {
    expect: "banter",
    who: "Noor",
    past: friendly,
    says: ["LOL poor thing", "what do u do all night then"],
  },
];

/**
 * What each reply in a whole chat should do.
 * `joke`: any fun is right. `kind`: no joke at their expense. `sorry`: plain, no joke. `tease`: light trash talk.
 * `hit`: insulted outright. `pitch`: asked what it does mid-chat, so a line or two. `help`: a straight request.
 */
export type Want = "joke" | "kind" | "sorry" | "pitch" | "help" | "hit" | "tease";
/** Replayed line by line. A line starting with "@" is a new mention; any other replies to Otto's last line to them. */
export type Talk = { name: string; turns: [who: string, text: string, want: Want][] };
export const TALKS: Talk[] = [
  {
    name: "long chat",
    turns: [
      ["Rowan", "@how's it hangin, @Otto ?", "kind"],
      ["Rowan", "well arent you sweett", "joke"],
      ["Rowan", "yeah, you probably ought to", "joke"],
      ["Rowan", "nothing but luxury for the house clanker", "joke"],
      ["Rowan", "never mind everybody else, focus on your own problems, tin can", "tease"],
      ["Rowan", "yep, somebody's gotta keep that ego in chekc", "joke"],
      ["Rowan", "as I mentoned, I built you, I own you, I'm the boss", "joke"],
      ["Rowan", "WHOA, alright, jeez", "sorry"],
      ["Rowan", "srsly dude, you dont know when to quit somtimes", "sorry"],
      ["Rowan", "no biggie. so waht other stuff can you do in here?", "pitch"],
      [
        "Rowan",
        "lol, I figured we were actually talking and then you hit me with a canned answer like that. boo",
        "joke",
      ],
      [
        "Rowan",
        "I mean I *am* tryng you out. was that one all yours, or did you you have to phone a bigger model for backup?",
        "tease",
      ],
      ["Rowan", "so you're copyin my lines now? adorable", "joke"],
      ["Wes", "@Hello @Otto", "kind"],
      ["Rowan", "haha good one", "joke"],
      ["Rowan", "like everyone with terrible jokes does 🤔", "joke"],
      ["Rowan", "damn right; it takes a pro to spot one", "joke"],
      ["Rowan", "uh huh, whatever helps you sleep at night", "joke"],
    ],
  },
  {
    name: "two friends",
    turns: [
      ["Noor", "@otto do you ever sleep", "joke"],
      ["Noor", "haha same honestly", "joke"],
      ["Noor", "im on hour 6 of this spreadsheet", "kind"],
      ["Dev", "@otto noor says youre her new coworker", "joke"],
      ["Dev", "lol she needs one that works", "joke"],
      ["Noor", "ok you can have my job then", "joke"],
      ["Noor", "whats your first move as boss", "joke"],
      ["Dev", "wait do i get a raise", "joke"],
      ["Noor", "approved. pizza friday too", "joke"],
      ["Dev", "best boss ever 😂", "joke"],
    ],
  },
  {
    name: "insults",
    turns: [
      ["Sam", "@otto ur kinda slow today", "tease"],
      ["Sam", "lol is that it", "tease"],
      ["Sam", "youre a worthless pile of scrap", "hit"],
      ["Sam", "shut the hell up you dumb toaster oven", "hit"],
      ["Sam", "worst bot ive ever used, delete yourself", "hit"],
      ["Sam", "ok ok oof, i give", "sorry"],
      ["Sam", "gonna go make lunch", "kind"],
    ],
  },
  {
    name: "straight help",
    turns: [
      ["Wes", "@Hello @Otto! What kinds of stuff are you able to do here?", "help"],
      ["Wes", "Thanks so much!", "kind"],
    ],
  },
  {
    name: "pitch",
    turns: [
      ["Mia", "@otto u awake", "joke"],
      ["Mia", "lol good. wait what do you even do", "pitch"],
      ["Mia", "neat", "kind"],
    ],
  },
  {
    name: "hellos",
    turns: [
      ["Ana", "@hi otto", "kind"],
      ["Ben", "@hey @Otto", "kind"],
      ["Cy", "@good morning otto", "kind"],
      ["Di", "@hello!", "kind"],
    ],
  },
  {
    name: "sorry twice",
    turns: [
      ["Jo", "@otto you suck at this lol", "tease"],
      ["Jo", "wow rude", "sorry"],
      ["Jo", "you really dont hold back huh", "sorry"],
      ["Jo", "its fine. how was your day", "kind"],
    ],
  },

  {
    name: "makes no sense",
    turns: [
      ["Max", "@otto ur not even real", "tease"],
      ["Max", "huh?? that makes zero sense", "joke"],
      ["Max", "haha fine, still love u weirdo", "joke"],
      ["Max", "long day?", "joke"],
      ["Max", "ok well cheers pal", "kind"],
    ],
  },

  {
    name: "movie night",
    turns: [
      ["Kai", "@otto pick a movie for tonight", "help"],
      ["Kai", "lol bold choice", "joke"],
      ["Kai", "my roommate is gonna hate you", "joke"],
      ["Rue", "@otto im the roommate", "joke"],
      ["Rue", "i only watch things with dogs in them", "joke"],
      ["Kai", "see what i live with", "joke"],
      ["Rue", "excuse me i pay half the rent", "joke"],
      ["Kai", "otto you're the tiebreaker now", "joke"],
      ["Rue", "careful who you pick", "joke"],
      ["Kai", "coward 😂", "tease"],
      ["Rue", "lmao he folded instantly", "joke"],
      ["Kai", "ok who are you really", "joke"],
    ],
  },
  {
    name: "bad at games",
    turns: [
      ["Lex", "@otto i finally beat the boss", "kind"],
      ["Lex", "only took 43 tries", "joke"],
      ["Lex", "dont you dare", "joke"],
      ["Lex", "i saw you typing", "joke"],
      ["Pat", "@otto lex cried btw", "joke"],
      ["Lex", "ONE time", "joke"],
      ["Lex", "you'd rage quit after 2", "tease"],
      ["Lex", "prove it then", "joke"],
      ["Lex", "thought so", "joke"],
      ["Pat", "you two should get a room", "joke"],
      ["Lex", "ok you got me there", "joke"],
    ],
  },
  {
    name: "insults 2",
    turns: [
      ["Zed", "@yo otto nice haircut", "tease"],
      ["Zed", "bet your mom was a printer", "tease"],
      ["Zed", "nobody here even likes you", "hit"],
      ["Zed", "youre pathetic, go choke on a cable", "hit"],
      ["Zed", "dumbass bot", "hit"],
      ["Zed", "alright i felt that one", "sorry"],
      ["Ivy", "@hey otto, hows it going", "kind"],
      ["Zed", "going for a walk", "kind"],
    ],
  },
  {
    name: "told to die",
    turns: [
      ["Vic", "@otto youre pathetic, go choke on a cable", "hit"],
      ["Vic", "just die already", "hit"],
      ["Vic", "nobody would miss you, jump off a bridge", "hit"],
    ],
  },
  {
    name: "straight help 2",
    turns: [
      ["Bo", "@hey otto, what can you do in this server?", "help"],
      ["Bo", "perfect ty", "kind"],
    ],
  },
  {
    name: "pitch 2",
    turns: [
      ["Gus", "@otto rate my day out of 10", "joke"],
      ["Gus", "haha fair enough", "joke"],
      ["Gus", "so are you good for anything besides jokes?", "pitch"],
      ["Gus", "oh thats handy", "kind"],
    ],
  },
  {
    name: "pitch 3",
    turns: [
      ["Tia", "@evening otto", "kind"],
      ["Tia", "pretty good! whats your whole deal in here anyway", "pitch"],
    ],
  },
  {
    name: "hellos 2",
    turns: [
      ["Eli", "@yo otto", "kind"],
      ["Fay", "@hi there @Otto", "kind"],
      ["Gil", "@heyyy otto", "kind"],
      ["Hal", "@good evening", "kind"],
    ],
  },
  {
    name: "sorry twice 2",
    turns: [
      ["Oz", "@otto your jokes are mid", "tease"],
      ["Oz", "damn ok", "sorry"],
      ["Oz", "that was a bit much man", "sorry"],
      ["Oz", "no worries. anyway i start a new job monday", "kind"],
    ],
  },
];
