import { describe, expect, it } from "vitest";
import {
  beginListNavigation,
  beginListRead,
  createListPaginationState,
  endListNavigation,
  finishNotesListPageTurn,
  planBackgroundListRefresh,
  shouldApplyListRead,
} from "./list-pagination.client.shared";

describe("list pagination coordination", () => {
  it("ignores stale reads after a newer page request starts", () => {
    const state = createListPaginationState();
    const first = beginListRead(state);
    const second = beginListRead(state);
    expect(shouldApplyListRead(state, first)).toBe(false);
    expect(shouldApplyListRead(state, second)).toBe(true);
  });

  it("defers background refresh while manual pagination is in flight", () => {
    const state = createListPaginationState();
    beginListNavigation(state);
    expect(planBackgroundListRefresh(state)).toBe("skip");
    const { runDeferredRefresh } = endListNavigation(state);
    expect(runDeferredRefresh).toBe(true);
    expect(planBackgroundListRefresh(state)).toBe("run");
  });

  it("does not request a deferred refresh when none was skipped", () => {
    const state = createListPaginationState();
    beginListNavigation(state);
    const { runDeferredRefresh } = endListNavigation(state);
    expect(runDeferredRefresh).toBe(false);
  });

  it("defers background refresh to the loaded list cursor after Next/Previous, not the pre-click URL", () => {
    const state = createListPaginationState();
    beginListNavigation(state);
    planBackgroundListRefresh(state);
    const loadedCursor = JSON.stringify({ version: 1, scope: "alliance:author", key: "c".repeat(64), id: "note-2", updatedAt: "2026-09-16T02:00:00.123456Z", rank: 0 });
    const { runDeferredRefresh, deferredRefreshCursor } = finishNotesListPageTurn(state, loadedCursor);
    expect(runDeferredRefresh).toBe(true);
    expect(deferredRefreshCursor).toBe(loadedCursor);
    expect(deferredRefreshCursor).not.toBe(null);
  });
});