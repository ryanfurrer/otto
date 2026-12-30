import { describe, expect, test } from "vitest";
import { commandUsed, errorFilter } from "./analytics";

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

describe("errorFilter", () => {
  const report = (value: string) => ({
    event: "$exception",
    properties: { context: "Saving a message failed", $exception_list: [{ type: "Error", value }] },
  });

  test("cleans error reports before they're queued", () => {
    const sent = errorFilter()(report('Missing access for "Maya" in 123456789012345678'));
    expect(JSON.stringify(sent)).not.toMatch(/Maya|123456789012345678/);
    expect(sent?.properties).toMatchObject({ app: "bot", context: "Saving a message failed" });
  });

  test("drops a report that was just sent", () => {
    const filter = errorFilter();
    expect(filter(report("Discord is down"))).not.toBeNull();
    expect(filter(report("Discord is down"))).toBeNull();
  });

  test("leaves command counts alone", () => {
    const event = { event: "command_used", properties: { command: "/remind set", kind: "slash" } };
    expect(errorFilter()(event)).toBe(event);
  });
});
