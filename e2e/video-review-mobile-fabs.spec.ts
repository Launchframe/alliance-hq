import { nanoid } from "nanoid";
import { expect, test } from "@playwright/test";

import { playwrightAuthCookies, getE2eSql } from "./fixtures/db";
import { createNativeVsScenario, seedVsReviewJob } from "./fixtures/vs-evidence";

test("phone review fabs step through issues, then save a draft or submit", async ({
  page,
}) => {
  const sql = getE2eSql();
  const fixture = await createNativeVsScenario(sql);
  const job = await seedVsReviewJob(sql, {
    allianceId: fixture.allianceId,
    actor: fixture.officer,
    recordedDate: "2026-08-31",
    rows: [
      {
        memberId: fixture.officer.memberId,
        memberName: fixture.officer.memberName,
        score: 1200,
      },
    ],
  });
  const unmatchedId = nanoid();
  await sql`
    INSERT INTO parsed_rows (
      id, parse_session_id, ocr_name, score, rank,
      member_id, member_name, match_confidence, match_method
    )
    VALUES (
      ${unmatchedId}, ${job.parseSessionId}, ${"Unmatched Snap"}, ${"800"}, ${2},
      ${null}, ${null}, ${null}, ${null}
    )
  `;

  await page.context().addCookies(playwrightAuthCookies(fixture.officer));
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto(`/tools/video-upload/${job.jobId}/review`);

  await expect(page.getByTestId("video-review-fabs")).toBeVisible({
    timeout: 20_000,
  });
  await expect(page.getByTestId("video-review-prev-issue-fab")).toBeVisible();
  await expect(page.getByTestId("video-review-next-issue-fab")).toBeVisible();
  await expect(page.getByTestId("video-review-submit-fab")).toHaveCount(0);
  await expect(
    page.getByRole("button", { name: /Save \d+ scores/ }),
  ).toBeHidden();

  await page.getByTestId("video-review-next-issue-fab").click();
  await expect(page.getByText("Unmatched Snap")).toBeVisible();

  await page
    .getByRole("row", { name: /Unmatched Snap/ })
    .getByRole("button", { name: "Delete" })
    .click();

  await expect(page.getByTestId("video-review-submit-fab")).toBeVisible();
  await expect(page.getByTestId("video-review-save-draft-fab")).toBeVisible();
  await expect(page.getByTestId("video-review-next-issue-fab")).toHaveCount(0);

  await page.getByTestId("video-review-save-draft-fab").click();
  await expect(page.getByText(/Draft saved on this device/)).toBeVisible();

  await page.getByTestId("video-review-submit-fab").click();
  await expect(
    page.getByText("Saved 1 VS scores in Alliance HQ.", { exact: true }),
  ).toBeVisible({ timeout: 20_000 });

  await page.setViewportSize({ width: 1280, height: 800 });
  await expect(page.getByTestId("video-review-fabs")).toBeHidden();
});
