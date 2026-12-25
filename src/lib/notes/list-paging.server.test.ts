import { describe, expect, it } from "vitest";
import { noteListCursorForPage, noteListPagingKey } from "./list-paging.server";
import { parseNoteListCursorLenient } from "./workspace.shared";

describe("note list paging keys", () => {
  const scope = "alliance:author";
  const filter = { view: "notebook" as const, q: "", notebook: "", source: "" as const, priority: "all" as const, sort: "recent" as const, label: "", member: "" };
  const pagingKey = noteListPagingKey(filter);
  const cursor = parseNoteListCursorLenient(JSON.stringify({
    version: 1,
    scope,
    key: pagingKey,
    id: "note-1",
    updatedAt: "2026-09-16T01:02:03.123456Z",
    rank: 0,
  }))!;

  it("accepts a cursor that matches the resolved filter key and scope", () => {
    expect(noteListCursorForPage(cursor, scope, pagingKey)).toEqual(cursor);
  });

  it("drops schema-valid cursors with another scope or filter key", () => {
    expect(noteListCursorForPage({ ...cursor, scope: "alliance:other" }, scope, pagingKey)).toBeNull();
    expect(noteListCursorForPage({ ...cursor, key: "b".repeat(64) }, scope, pagingKey)).toBeNull();
    expect(noteListCursorForPage(parseNoteListCursorLenient(JSON.stringify({ ...cursor, key: noteListPagingKey({ ...filter, view: "inbox" }) })), scope, pagingKey)).toBeNull();
  });
});