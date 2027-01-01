import { expect, test } from "vitest";
import { clearestLine, freshestLine } from "./freshLine";

test("a line that opens by repeating the member's words loses to one that doesn't", () => {
  const lines = ["Nine in a row? Maybe the games aren't the problem.", "Your controller wants a transfer."];
  expect(freshestLine(lines, { message: "I just lost nine games in a row", said: [], saidBefore: [] })).toBe("Your controller wants a transfer.");
});

test("a line built on the member's word loses, even when it doesn't only repeat it", () => {
  const lines = ["Yikes is a weather report now.", "Sorry, that was unkind."];
  expect(freshestLine(lines, { message: "yikes", said: [], saidBefore: [] })).toBe("Sorry, that was unkind.");
});

test("a line that brings back a joke Otto just made loses to a new one", () => {
  const lines = ["The kettle is still plotting.", "Bold plan. See you at breakfast."];
  const said = ["Careful, my lawyer is a kettle with a temper."];
  expect(freshestLine(lines, { message: "I'm pulling your plug", said, saidBefore: [] })).toBe("Bold plan. See you at breakfast.");
});

test("a repeated line still beats saying nothing, and blank lines are never picked", () => {
  expect(freshestLine([" ", "Bleak? Rude."], { message: "that sounds bleak", said: ["Bleak? Rude."], saidBefore: [] })).toBe("Bleak? Rude.");
  expect(freshestLine(["", " "], { message: "hi", said: [], saidBefore: [] })).toBeUndefined();
});

test("a greeting nearly the same as one from further back loses to a new one", () => {
  const lines = ["Hey! Hope your morning is going well.", "Hey you, what's new?"];
  const saidBefore = ["Sleep is for people with pillows.", "Hi! Hope your morning is going well so far."];
  expect(freshestLine(lines, { message: "hi otto", said: [], saidBefore })).toBe("Hey you, what's new?");
});

test("one word from further back doesn't rule a line out", () => {
  const lines = ["Yikes, sorry about that.", "Pasta sounds great, save me some."];
  const heard = { message: "yikes, i burned dinner", said: [], saidBefore: ["I'd trade every leaderboard for some pasta."] };
  expect(freshestLine(lines, heard)).toBe("Pasta sounds great, save me some.");
});

test("an apology still gets posted when every draft sounds familiar", () => {
  const lines = ["Sorry, that was too much.", "Sorry, that was too harsh."];
  const heard = { message: "that hurt", said: [], saidBefore: ["Sorry, that was too much.", "Sorry, that was too harsh."] };
  expect(lines).toContain(freshestLine(lines, heard));
});

test("explaining a line can use its words again, but not just say it again", () => {
  const joke = "The walrus filed that under soup.";
  const heard = { message: "what walrus?", said: [joke], saidBefore: [] };
  expect(clearestLine([joke, "The walrus was meant to be your roommate."], heard)).toBe("The walrus was meant to be your roommate.");
});
