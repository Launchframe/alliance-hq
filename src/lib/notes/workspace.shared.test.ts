import { describe, expect, it, vi } from "vitest";
import { createNotesNavigation } from "./navigation.shared";
import { noteFieldsSchema, notePatchSchema, noteRouteId, noteTitle, notePriorityRank, normalizeNoteLabels, notesWorkspaceLocation, noteListFilterSchema, parseNoteListCursor, parseNoteListCursorLenient, activeNoteListCursorParam, noteWorkspaceStateSchema, readWorkspaceState, readWorkspaceStateFromQuery, clampWorkspaceBoardsView, workspaceStateLocation, workspacePreferenceWriteSchema, scopedWorkspaceLocation, readNoteListFilter } from "./workspace.shared";

describe("guarded Notes navigation", () => {
  it("keeps the current view until unsaved changes are resolved", async () => {
    const commit = vi.fn(), restore = vi.fn(), keep = vi.fn();
    const store = createNotesNavigation({ url: "/notes?note=one", commit, restore });
    store.register(() => ({ dirty: true, keep }));
    store.request({ url: "/notes?view=tasks", mode: "external", index: 0 });
    expect(store.getSnapshot().url).toBe("/notes?note=one");
    expect(commit).not.toHaveBeenCalled();
    await store.resolve("cancel");
    expect(restore).toHaveBeenCalledWith("/notes?note=one", 0, 0);
    store.request({ url: "/notes?view=tasks", mode: "push" });
    await store.resolve("keep");
    expect(keep).toHaveBeenCalledOnce();
    expect(commit).toHaveBeenCalledWith("/notes?view=tasks", "push", 1);
  });
  it("does not discard edits for a non-destructive layout change", () => {
    const commit = vi.fn();
    const store = createNotesNavigation({ url: "/notes?note=one", commit, restore: vi.fn() });
    store.register(() => ({ dirty: true }));
    store.request({ url: "/notes?note=one&layout=list", mode: "push" });
    expect(commit).toHaveBeenCalledOnce();
    expect(store.getSnapshot().pending).toBeNull();
  });
  it("never changes history after the owning workspace is disposed", async () => {
    let finish!: () => void;
    const saved = new Promise<void>((resolve) => { finish = resolve; });
    const commit = vi.fn(), store = createNotesNavigation({ url: "/notes?draft=one", commit, restore: vi.fn() });
    store.register(() => ({ dirty: true, keep: () => saved }));
    store.request({ url: "/notes", mode: "push" });
    const resolution = store.resolve("keep"); store.dispose(); finish(); await resolution;
    expect(commit).not.toHaveBeenCalled();
  });
});

describe("scoped workspace navigation", () => {
  const scope = "alliance:author";
  it("uses saved preferences only as defaults for explicit URL state", () => {
    const saved = noteWorkspaceStateSchema.parse({ view: "shared", source: "discord", layout: "list", boardGroup: "team" });
    expect(readWorkspaceState(new URLSearchParams(), saved, scope)).toEqual(saved);
    expect(readWorkspaceState(new URLSearchParams("view=inbox&source=web&boardClosed=1"), saved, scope)).toMatchObject({ view: "inbox", source: "web", layout: "list", boardClosed: true });
  });
  it("round trips Unicode filters and keeps bodies and focus out of persisted preferences", () => {
    const state = noteWorkspaceStateSchema.parse({ view: "notebook", notebook: "Estratégia", q: "rally plan", priority: "none", layout: "list" });
    const url = workspaceStateLocation("/pt-BR/notes", "?note=one", state, scope);
    expect(readWorkspaceState(new URLSearchParams(url.split("?")[1]), noteWorkspaceStateSchema.parse({}), scope)).toEqual(state);
    expect(url).toContain("note=one");
    expect(workspacePreferenceWriteSchema.safeParse({ expectedScope: scope, expectedVersion: 0, state: { ...state, body: "private text" } }).success).toBe(false);
    expect(workspacePreferenceWriteSchema.safeParse({ expectedScope: scope, expectedVersion: 0, state: { ...state, note: "one" } }).success).toBe(false);
  });
  it("normalizes scoped defaults without carrying private filters onto other pages", () => {
    const saved = noteWorkspaceStateSchema.parse({ q: "Private query", view: "inbox" });
    expect(scopedWorkspaceLocation("/teamwork", saved, scope)).toBe("/teamwork");
    const normalized = new URL(scopedWorkspaceLocation("/pt-BR/notes?workspaceScope=other&note=shared&cursor=stale&q=Other", saved, scope), "https://notes.invalid");
    expect(normalized.searchParams.get("q")).toBe("Private query");
    expect(normalized.searchParams.get("note")).toBe("shared");
    expect(normalized.searchParams.has("cursor")).toBe(false);
    expect(normalized.searchParams.get("workspaceScope")).toBe(scope);
    expect(readWorkspaceState(new URLSearchParams("q=Two+words+"), saved, scope).q).toBe("Two words ");
  });
  it("does not apply another account or alliance's URL preferences", () => {
    const saved = noteWorkspaceStateSchema.parse({ view: "tasks" });
    const params = new URLSearchParams({ workspaceScope: "other:principal", view: "notebook", notebook: "Private folder", q: "Private query" });
    expect(readWorkspaceState(params, saved, scope)).toEqual(saved);
  });
  it("does not keep a boards view when the actor cannot read boards", () => {
    const boards = noteWorkspaceStateSchema.parse({ view: "boards" });
    expect(clampWorkspaceBoardsView(boards, false).view).toBe("notebook");
    expect(clampWorkspaceBoardsView(boards, true).view).toBe("boards");
    expect(clampWorkspaceBoardsView(noteWorkspaceStateSchema.parse({ view: "tasks" }), false).view).toBe("tasks");
    const fromUrl = readWorkspaceState(new URLSearchParams("view=boards"), noteWorkspaceStateSchema.parse({}), scope);
    expect(clampWorkspaceBoardsView(fromUrl, false).view).toBe("notebook");
  });
  it("accepts the teams view while remaining backward-safe for older saved states", () => {
    expect(noteWorkspaceStateSchema.parse({ view: "teams" }).view).toBe("teams");
    expect(readWorkspaceState(new URLSearchParams("view=teams"), noteWorkspaceStateSchema.parse({}), scope).view).toBe("teams");
    expect(noteWorkspaceStateSchema.parse({ view: "workQueue" }).view).toBe("workQueue");
    expect(readWorkspaceState(new URLSearchParams("view=workQueue"), noteWorkspaceStateSchema.parse({}), scope).view).toBe("workQueue");
    expect(noteWorkspaceStateSchema.parse({ view: "chatLogs" }).view).toBe("chatLogs");
    expect(readWorkspaceState(new URLSearchParams("view=chatLogs"), noteWorkspaceStateSchema.parse({}), scope).view).toBe("chatLogs");
    expect(noteWorkspaceStateSchema.parse({}).view).toBe("notebook");
    expect(noteWorkspaceStateSchema.safeParse({ view: "bogus" }).success).toBe(false);
  });
  it("canonicalizes the legacy imports view while preserving the selected chat log", () => {
    expect(readWorkspaceState(new URLSearchParams("view=imports"), noteWorkspaceStateSchema.parse({}), scope).view).toBe("chatLogs");
    expect(readWorkspaceState(new URLSearchParams(), noteWorkspaceStateSchema.parse({ view: "imports" }), scope).view).toBe("chatLogs");
    const canonical = new URL(scopedWorkspaceLocation("/notes?view=imports&import=log-one", noteWorkspaceStateSchema.parse({}), scope), "https://notes.invalid");
    expect(canonical.searchParams.get("view")).toBe("chatLogs");
    expect(canonical.searchParams.get("chatLog")).toBe("log-one");
    expect(canonical.searchParams.has("import")).toBe(false);
    const explicit = new URL(scopedWorkspaceLocation("/notes?view=imports&chatLog=kept&import=dropped", noteWorkspaceStateSchema.parse({}), scope), "https://notes.invalid");
    expect(explicit.searchParams.get("chatLog")).toBe("kept");
    expect(explicit.searchParams.has("import")).toBe(false);
  });
});

describe("note list boundaries", () => {
  it("restores exact label and member filters without interpreting them as search text", () => {
    expect(readNoteListFilter(new URLSearchParams({ label: "Raid planning", member: "commander-reference" }))).toMatchObject({ label: "Raid planning", member: "commander-reference", q: "" });
    expect(noteListFilterSchema.safeParse({ label: "x".repeat(33) }).success).toBe(false);
    expect(noteWorkspaceStateSchema.parse({ boardLabel: "Raid planning" }).boardLabel).toBe("Raid planning");
  });
  it("normalizes bounded filters without inventing a priority", () => {
    expect(noteListFilterSchema.parse({})).toEqual({ view: "notebook", q: "", notebook: "", source: "", priority: "all", sort: "recent", label: "", member: "" });
    expect(noteListFilterSchema.safeParse({ priority: "none", source: "discord" }).success).toBe(true);
    expect(noteListFilterSchema.safeParse({ q: "x".repeat(201) }).success).toBe(false);
    expect(noteListFilterSchema.safeParse({ sort: "arbitrary" }).success).toBe(false);
  });
  it("preserves exact cursor timestamps and rejects malformed query lineage", () => {
    const cursor = { version: 1, scope: "alliance:author", key: "a".repeat(64), id: "meeting:legacy", updatedAt: "2026-09-16T01:02:03.123456Z", rank: 0 };
    expect(parseNoteListCursor(JSON.stringify(cursor))).toEqual(cursor);
    expect(parseNoteListCursor(null)).toBeNull();
    for (const value of ["{}", "null", "x".repeat(901), JSON.stringify({ ...cursor, rank: 5 }), JSON.stringify({ ...cursor, updatedAt: "yesterday" })]) expect(() => parseNoteListCursor(value)).toThrow();
  });

  it("falls back lenient list cursors and malformed workspace view params without throwing", () => {
    const scope = "alliance:author";
    const saved = noteWorkspaceStateSchema.parse({ view: "notebook", q: "saved" });
    const cursor = { version: 1, scope, key: "b".repeat(64), id: "note-1", updatedAt: "2026-09-16T01:02:03.123456Z", rank: 1 };
    expect(parseNoteListCursorLenient(JSON.stringify(cursor))).toEqual(cursor);
    expect(parseNoteListCursorLenient(null)).toBeNull();
    for (const value of ["{}", "stale", JSON.stringify({ ...cursor, rank: 9 })]) expect(parseNoteListCursorLenient(value)).toBeNull();
    expect(readWorkspaceStateFromQuery(new URLSearchParams("view=bogus&q=other"), saved, scope)).toEqual(saved);
    expect(readWorkspaceStateFromQuery(new URLSearchParams("view=shared"), saved, scope).view).toBe("shared");
  });

  it("keeps strict readWorkspaceState for writes while lenient URL parsing survives malformed view on render", () => {
    const scope = "alliance:author";
    const saved = noteWorkspaceStateSchema.parse({ view: "notebook", q: "saved" });
    expect(() => readWorkspaceState(new URLSearchParams("view=bogus&q=other"), saved, scope)).toThrow();
    expect(readWorkspaceStateFromQuery(new URLSearchParams("view=bogus&q=other"), saved, scope)).toEqual(saved);
    expect(() => scopedWorkspaceLocation("/notes?view=bogus", saved, scope, null)).not.toThrow();
  });

  it("strips unusable list cursors and malformed view params during scoped URL normalization", () => {
    const scope = "alliance:author";
    const saved = noteWorkspaceStateSchema.parse({ view: "notebook", q: "saved" });
    const pagingKey = "a".repeat(64);
    const stale = JSON.stringify({ version: 1, scope, key: "b".repeat(64), id: "note-1", updatedAt: "2026-09-16T01:02:03.123456Z", rank: 0 });
    const normalized = new URL(scopedWorkspaceLocation(`/notes?view=bogus&cursor=${encodeURIComponent(stale)}`, saved, scope, pagingKey), "https://notes.invalid");
    expect(normalized.searchParams.get("view")).toBe("notebook");
    expect(normalized.searchParams.has("cursor")).toBe(false);
    expect(readWorkspaceStateFromQuery(normalized.searchParams, saved, scope)).toEqual(saved);
    expect(activeNoteListCursorParam(stale, scope, pagingKey, null)).toBeNull();
    expect(activeNoteListCursorParam(null, scope, pagingKey, "loaded")).toBeNull();
    expect(activeNoteListCursorParam("", scope, pagingKey, "loaded")).toBeNull();
  });

  it("treats a missing URL cursor as page one even when a later page is still loaded", () => {
    const scope = "alliance:author";
    const pagingKey = "a".repeat(64);
    const pageTwo = JSON.stringify({ version: 1, scope, key: pagingKey, id: "note-2", updatedAt: "2026-09-16T02:00:00.123456Z", rank: 0 });
    expect(activeNoteListCursorParam(null, scope, pagingKey, pageTwo)).toBeNull();
  });

  it("uses the fallback only when the URL still carries a stale cursor for the active filter", () => {
    const scope = "alliance:author";
    const notebookKey = "a".repeat(64);
    const inboxKey = "b".repeat(64);
    const pageTwoNotebook = JSON.stringify({ version: 1, scope, key: notebookKey, id: "note-2", updatedAt: "2026-09-16T02:00:00.123456Z", rank: 0 });
    const staleInUrl = JSON.stringify({ version: 1, scope, key: notebookKey, id: "note-2", updatedAt: "2026-09-16T02:00:00.123456Z", rank: 0 });
    expect(activeNoteListCursorParam(null, scope, inboxKey, pageTwoNotebook)).toBeNull();
    expect(activeNoteListCursorParam(staleInUrl, scope, inboxKey, pageTwoNotebook)).toBe(pageTwoNotebook);
    expect(activeNoteListCursorParam(pageTwoNotebook, scope, notebookKey, null)).toBe(pageTwoNotebook);
  });
});

describe("note workspace fields", () => {
  it("normalizes canonical meeting IDs across locale rewrites without decoding arbitrary paths", () => {
    expect(noteRouteId("meeting%3Alegacy-id")).toBe("meeting:legacy-id");
    expect(noteRouteId("meeting:legacy-id")).toBe("meeting:legacy-id");
    expect(noteRouteId("ordinary-note")).toBe("ordinary-note");
    expect(noteRouteId("other%2Fpath")).toBe("other%2Fpath");
  });
  it("preserves authorized board and filter deep links while changing focus", () => {
    expect(notesWorkspaceLocation("/pt-BR/notes", "?view=boards&board=one&task=old", { task: "next", boardGroup: "assignee" })).toBe("/pt-BR/notes?view=boards&board=one&task=next&boardGroup=assignee");
    expect(notesWorkspaceLocation("/notes", "?task=old", { task: null })).toBe("/notes");
  });
  it("keeps unprioritized thoughts distinct from low priority", () => {
    expect(noteFieldsSchema.parse({ body: "Some thoughts" }).priority).toBeNull();
    expect(noteFieldsSchema.parse({ body: "Follow up", priority: "low" }).priority).toBe("low");
    expect(notePriorityRank(null)).toBeLessThan(notePriorityRank("low"));
    expect(notePriorityRank("urgent")).toBeGreaterThan(notePriorityRank("high"));
  });

  it("validates real journal dates and bounded fields", () => {
    expect(noteFieldsSchema.safeParse({ body: "Entry", journalDate: "2026-02-30" }).success).toBe(false);
    expect(noteFieldsSchema.safeParse({ body: "Entry", journalDate: "2026-02-28" }).success).toBe(true);
    expect(noteFieldsSchema.safeParse({ body: " ", title: "Title" }).success).toBe(false);
    expect(noteFieldsSchema.safeParse({ body: "Entry", title: "x".repeat(161) }).success).toBe(false);
    expect(noteFieldsSchema.safeParse({ body: "Entry", priority: "critical" }).success).toBe(false);
  });

  it("normalizes labels without losing their language", () => {
    expect(normalizeNoteLabels([" Rally ", "rally", "Estratégia", ""])).toEqual(["Rally", "Estratégia"]);
    expect(noteFieldsSchema.parse({ body: "Entry", notebook: "   " }).notebook).toBeNull();
  });

  it("does not apply creation defaults to partial edits", () => {
    expect(notePatchSchema.parse({ expectedVersion: 2, body: "Updated body" })).toEqual({ expectedVersion: 2, body: "Updated body" });
    expect(notePatchSchema.parse({ expectedVersion: 3, priority: null })).toEqual({ expectedVersion: 3, priority: null });
  });

  it("uses a readable legacy title without changing the original body", () => {
    const note = { title: "", body: "\n## Rally coverage\n\nDetails remain here." };
    expect(noteTitle(note)).toBe("Rally coverage");
    expect(note.body).toContain("## Rally coverage");
    expect(noteTitle({ title: "Custom title", body: "Different first line" })).toBe("Custom title");
  });
});
