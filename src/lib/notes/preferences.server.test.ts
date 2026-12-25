import { describe, expect, it } from "vitest";
import { noteWorkspaceStateSchema } from "./workspace.shared";
import { resolveWorkspaceListQuery } from "./preferences.server";

describe("resolveWorkspaceListQuery", () => {
  const scope = "alliance:author";
  const saved = noteWorkspaceStateSchema.parse({ view: "inbox", q: "saved query", layout: "list" });
  const preferences = { scope, version: 3, state: saved };

  it("falls back to saved preferences when the list cursor query is malformed or stale", () => {
    for (const cursor of ["{}", "stale", JSON.stringify({ version: 2 }), "x".repeat(901)]) {
      const resolved = resolveWorkspaceListQuery(preferences, true, new URLSearchParams({ cursor }));
      expect(resolved.cursor).toBeNull();
      expect(resolved.preferences.state).toEqual(saved);
      expect(resolved.filter).toMatchObject({ view: "inbox", q: "saved query" });
    }
  });

  it("falls back to saved preferences when the workspace view query is malformed", () => {
    const resolved = resolveWorkspaceListQuery(preferences, true, new URLSearchParams({ view: "bogus", q: "other" }));
    expect(resolved.preferences.state).toEqual(saved);
    expect(resolved.filter.view).toBe("inbox");
    expect(resolved.cursor).toBeNull();
  });

  it("still honors valid explicit workspace and cursor query params", () => {
    const cursor = JSON.stringify({
      version: 1,
      scope,
      key: "a".repeat(64),
      id: "meeting:legacy",
      updatedAt: "2026-09-16T01:02:03.123456Z",
      rank: 0,
      direction: "next",
    });
    const resolved = resolveWorkspaceListQuery(preferences, true, new URLSearchParams({ view: "shared", source: "web", cursor }));
    expect(resolved.preferences.state).toMatchObject({ view: "shared", source: "web", q: "saved query", layout: "list" });
    expect(resolved.filter.view).toBe("shared");
    expect(resolved.cursor).toMatchObject({ id: "meeting:legacy", direction: "next" });
  });
});