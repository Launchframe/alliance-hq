import { readFileSync } from "node:fs";
import path from "node:path";

import { describe, expect, it } from "vitest";

import { TIME_OFF_SLASH_COMMANDS } from "@/lib/time-off/discord-command-names";

import {
  DISCORD_BOT_HELP_STARTER_COMMANDS,
  allDocumentedDiscordBotHelpCommands,
} from "@/lib/guides/discord-bot-help.shared";

/** Top-level slash `name` values from `scripts/discord/register-commands.mjs`. */
function loadRegisteredSlashCommandNames(): Set<string> {
  const registerPath = path.join(
    process.cwd(),
    "scripts/discord/register-commands.mjs",
  );
  const source = readFileSync(registerPath, "utf8");
  const names = new Set<string>();

  for (const match of source.matchAll(
    /^\s{2}\{\s*\n\s{4}name: "([^"]+)"/gm,
  )) {
    names.add(match[1]!);
  }

  for (const command of TIME_OFF_SLASH_COMMANDS) {
    names.add(command);
  }
  names.add("plunder-plan");

  return names;
}

describe("discord-bot-help.shared", () => {
  it("documents starter commands that are registered", () => {
    const registered = loadRegisteredSlashCommandNames();
    for (const command of DISCORD_BOT_HELP_STARTER_COMMANDS) {
      expect(registered.has(command), command).toBe(true);
    }
  });

  it("documents only registered slash commands", () => {
    const registered = loadRegisteredSlashCommandNames();
    const undocumented: string[] = [];
    for (const command of allDocumentedDiscordBotHelpCommands()) {
      if (!registered.has(command)) {
        undocumented.push(command);
      }
    }
    expect(undocumented).toEqual([]);
  });
});