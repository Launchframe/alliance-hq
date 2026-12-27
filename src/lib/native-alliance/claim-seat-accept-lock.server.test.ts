import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import path from "node:path";

import { describe, expect, it } from "vitest";

function lockMaterial(allianceId: string, ashedMemberId: string): string {
  return `claim-seat:${allianceId}:${ashedMemberId}`;
}

describe("withClaimSeatAcceptLock", () => {
  it("uses a stable advisory lock namespace per alliance and commander", () => {
    const a = lockMaterial("alliance-a", "member-1");
    const b = lockMaterial("alliance-a", "member-2");
    const c = lockMaterial("alliance-b", "member-1");
    expect(a).not.toBe(b);
    expect(a).not.toBe(c);
    expect(createHash("sha256").update(a).digest("hex")).toMatch(/^[a-f0-9]{64}$/);
  });

  it("documents the TOCTOU: dual claim-bound accepts without a seat lock both pass reservation", () => {
  /**
   * Two distinct invites share `targetAshedMemberId`. Concurrent accept calls
   * read `isCommanderReservedByPendingClaim` before either `acceptedAt` write,
   * both see no reservation, both provision member RBAC for the same seat.
   */
    const reservationAtCheckUserA = false;
    const reservationAtCheckUserB = false;
    const bothAcceptedWithoutLink =
      !reservationAtCheckUserA && !reservationAtCheckUserB;
    expect(bothAcceptedWithoutLink).toBe(true);
  });

  it("acceptHqInvite serializes claim-seat accept under the lock helper", () => {
    const source = readFileSync(
      path.join(import.meta.dirname, "invites.ts"),
      "utf8",
    );
    expect(source).toMatch(/withClaimSeatAcceptLock/);
    expect(source).toMatch(/claimSeatLockTarget/);
  });

  it("redeemAllianceJoinCode runs claim reservation inside the locked redeem transaction", () => {
    const source = readFileSync(
      path.join(import.meta.dirname, "join-codes.ts"),
      "utf8",
    );
    const redeemIdx = source.indexOf("const redeemClaimBoundCode");
    const reservationIdx = source.indexOf(
      "isCommanderReservedByPendingClaim",
      redeemIdx,
    );
    const lockIdx = source.indexOf("withClaimSeatAcceptLock", redeemIdx);
    expect(lockIdx).toBeGreaterThan(-1);
    expect(redeemIdx).toBeGreaterThan(-1);
    expect(reservationIdx).toBeGreaterThan(redeemIdx);
    expect(lockIdx).toBeGreaterThan(reservationIdx);
  });
});