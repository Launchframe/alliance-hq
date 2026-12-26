/** Client-side list pager coordination for Notes summary and history import lists. */

export type ListPaginationState = {
  readGeneration: number;
  navigating: boolean;
  refreshPending: boolean;
};

export function createListPaginationState(): ListPaginationState {
  return { readGeneration: 0, navigating: false, refreshPending: false };
}

export function beginListRead(state: ListPaginationState): number {
  state.readGeneration += 1;
  return state.readGeneration;
}

export function shouldApplyListRead(state: ListPaginationState, generation: number): boolean {
  return generation === state.readGeneration;
}

export function beginListNavigation(state: ListPaginationState): void {
  state.navigating = true;
}

export function endListNavigation(state: ListPaginationState): { runDeferredRefresh: boolean } {
  state.navigating = false;
  const runDeferredRefresh = state.refreshPending;
  state.refreshPending = false;
  return { runDeferredRefresh };
}

/** Whether a focus/interval refresh should run now or wait until manual pagination settles. */
export function planBackgroundListRefresh(state: ListPaginationState): "run" | "skip" {
  if (state.navigating) {
    state.refreshPending = true;
    return "skip";
  }
  return "run";
}

/** Called only after a successful page turn updates navigation to `loadedCursor`. */
export function finishNotesListPageTurn(state: ListPaginationState, loadedCursor: string | null): {
  runDeferredRefresh: boolean;
  deferredRefreshCursor: string | null;
} {
  const { runDeferredRefresh } = endListNavigation(state);
  return { runDeferredRefresh, deferredRefreshCursor: runDeferredRefresh ? loadedCursor : null };
}