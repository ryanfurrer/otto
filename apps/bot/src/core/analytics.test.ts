import { describe, expect, test } from "vitest";
import { commandUsed } from "./analytics";

describe("commandUsed", () => {
  test("slash commands, with their subcommand", () => {
    expect(commandUsed("command:/remind set")).toEqual({ command: "/remind set", kind: "slash" });
    expect(commandUsed("command:tracker")).toEqual({ command: "tracker", kind: "slash" });
  });

  test("mention commands", () => {
    expect(commandUsed("mention:reply")).toEqual({ command: "reply", kind: "mention" });
  });

  test("context menu commands", () => {
    expect(commandUsed("app:Remind me about this")).toEqual({ command: "Remind me about this", kind: "context_menu" });
  });

  test("anything else isn't a command", () => {
    expect(commandUsed("summary:posted")).toBeNull();
    expect(commandUsed("command:")).toBeNull();
    expect(commandUsed("no prefix")).toBeNull();
  });
});
