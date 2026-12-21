import { describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));

import { buildMissingScoreDigestEmail } from "./missing-score-digest.server";

describe("missing score digest email", () => {
  it("lists missing VS scores and donations without officer recipients", () => {
    const email = buildMissingScoreDigestEmail([
      {
        allianceId: "ally-1",
        allianceTag: "LFgo",
        missingVsDaily: ["2026-09-05"],
        missingVsWeekly: ["2026-09-06"],
        missingDonations: ["2026-09-05"],
        syncBlocked: true,
      },
    ]);
    expect(email.subject).toContain("missing VS scores or donations");
    expect(email.text).toContain("LFgo");
    expect(email.text).toContain("Missing daily VS scores for 2026-09-05.");
    expect(email.text).toContain("Missing weekly VS totals for 2026-09-06.");
    expect(email.text).toContain("Missing donation scores for 2026-09-05.");
    expect(email.text).toContain("platform maintainers only");
    expect(email.html).toContain("LFgo");
  });
});
