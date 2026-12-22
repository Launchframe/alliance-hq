import { describe, expect, it } from "vitest";

import { createNotesNavigation } from "@/lib/notes/navigation.shared";

describe("createNotesNavigation save", () => {
  it("saves dirty drafts before running a blocked in-page action", async () => {
    const commits: string[] = [];
    const store = createNotesNavigation({
      url: "/trains",
      commit: (url) => {
        commits.push(url);
      },
      restore: () => undefined,
    });
    store.activate(0);

    let dirty = true;
    let saved = false;
    store.register(() => ({
      dirty,
      keys: ["pathname"],
      save: async () => {
        saved = true;
        dirty = false;
      },
      discard: () => {
        dirty = false;
      },
    }));

    let continued = false;
    store.request({
      url: "/trains",
      mode: "replace",
      action: () => {
        continued = true;
      },
    });

    expect(store.getSnapshot().pending).not.toBeNull();
    expect(store.getSnapshot().canSave).toBe(true);
    await store.resolve("save");
    expect(saved).toBe(true);
    expect(continued).toBe(true);
    expect(store.getSnapshot().pending).toBeNull();
    expect(commits).toEqual(["/trains"]);
  });

  it("stays put when save leaves drafts unsaved", async () => {
    const store = createNotesNavigation({
      url: "/trains",
      commit: () => undefined,
      restore: () => undefined,
    });
    store.activate(0);
    store.register(() => ({
      dirty: true,
      keys: ["pathname"],
      save: async () => undefined,
      discard: () => undefined,
    }));

    let continued = false;
    store.request({
      url: "/trains",
      mode: "replace",
      action: () => {
        continued = true;
      },
    });
    await store.resolve("save");
    expect(continued).toBe(false);
    expect(store.getSnapshot().pending).not.toBeNull();
  });
});
