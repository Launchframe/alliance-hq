import "server-only";

import { redactIntakeText } from "./intake.shared";
import { knowledgeHash } from "./mutations.server";
import type { NoteListCursor, NoteListFilter } from "./workspace.shared";
import { noteListFilterSchema } from "./workspace.shared";

export function noteListPagingKey(raw: NoteListFilter): string {
  const filter = noteListFilterSchema.parse(raw);
  const q = redactIntakeText(filter.q);
  const label = redactIntakeText(filter.label);
  return knowledgeHash([filter.view, q, filter.notebook, filter.source, filter.priority, filter.sort, ...(label || filter.member ? [label, filter.member] : [])]);
}

export function noteListCursorForPage(cursor: NoteListCursor | null, scope: string, pagingKey: string): NoteListCursor | null {
  if (!cursor || cursor.scope !== scope || cursor.key !== pagingKey) return null;
  return cursor;
}