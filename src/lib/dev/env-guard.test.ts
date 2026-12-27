import { afterEach, describe, expect, it, vi } from "vitest";

import {
  isDevOrPreviewEnvironment,
  isE2eHarnessEnabled,
  isTestMatrixSwitchEnabled,
} from "@/lib/dev/env-guard";

describe("isDevOrPreviewEnvironment", () => {
  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it("is disabled on Vercel production", () => {
    vi.stubEnv("E2E_TEST", "");
    vi.stubEnv("VERCEL_ENV", "production");
    vi.stubEnv("NODE_ENV", "production");
    expect(isDevOrPreviewEnvironment()).toBe(false);
  });

  it("is enabled on Vercel preview", () => {
    vi.stubEnv("E2E_TEST", "");
    vi.stubEnv("VERCEL_ENV", "preview");
    vi.stubEnv("NODE_ENV", "production");
    expect(isDevOrPreviewEnvironment()).toBe(true);
  });

  it("is enabled on Vercel development", () => {
    vi.stubEnv("E2E_TEST", "");
    vi.stubEnv("VERCEL_ENV", "development");
    vi.stubEnv("NODE_ENV", "development");
    expect(isDevOrPreviewEnvironment()).toBe(true);
  });

  it("is enabled in local dev (no VERCEL_ENV)", () => {
    vi.stubEnv("E2E_TEST", "");
    vi.stubEnv("VERCEL_ENV", "");
    vi.stubEnv("NODE_ENV", "development");
    expect(isDevOrPreviewEnvironment()).toBe(true);
  });

  it("is disabled in a local production build", () => {
    vi.stubEnv("E2E_TEST", "");
    vi.stubEnv("VERCEL_ENV", "");
    vi.stubEnv("NODE_ENV", "production");
    expect(isDevOrPreviewEnvironment()).toBe(false);
  });

  it("is enabled under E2E_TEST even for production builds", () => {
    vi.stubEnv("E2E_TEST", "true");
    vi.stubEnv("VERCEL_ENV", "");
    vi.stubEnv("NODE_ENV", "production");
    expect(isDevOrPreviewEnvironment()).toBe(true);
  });

  it("is disabled on Vercel production even when E2E_TEST is set", () => {
    vi.stubEnv("E2E_TEST", "true");
    vi.stubEnv("VERCEL_ENV", "production");
    vi.stubEnv("NODE_ENV", "production");
    expect(isDevOrPreviewEnvironment()).toBe(false);
  });
});

describe("isTestMatrixSwitchEnabled", () => {
  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it("is disabled on Vercel preview without explicit opt-in", () => {
    vi.stubEnv("E2E_TEST", "");
    vi.stubEnv("VERCEL_ENV", "preview");
    vi.stubEnv("NODE_ENV", "production");
    vi.stubEnv("HQ_DEV_TEST_MATRIX_SWITCH", "");
    expect(isTestMatrixSwitchEnabled()).toBe(false);
  });

  it("is enabled on Vercel preview when HQ_DEV_TEST_MATRIX_SWITCH is on", () => {
    vi.stubEnv("E2E_TEST", "");
    vi.stubEnv("VERCEL_ENV", "preview");
    vi.stubEnv("NODE_ENV", "production");
    vi.stubEnv("HQ_DEV_TEST_MATRIX_SWITCH", "1");
    expect(isTestMatrixSwitchEnabled()).toBe(true);
  });

  it("is enabled locally without VERCEL_ENV", () => {
    vi.stubEnv("E2E_TEST", "");
    vi.stubEnv("VERCEL_ENV", "");
    vi.stubEnv("NODE_ENV", "development");
    expect(isTestMatrixSwitchEnabled()).toBe(true);
  });

  it("is enabled under E2E_TEST", () => {
    vi.stubEnv("E2E_TEST", "true");
    vi.stubEnv("VERCEL_ENV", "preview");
    vi.stubEnv("NODE_ENV", "production");
    expect(isTestMatrixSwitchEnabled()).toBe(true);
  });
});

describe("isE2eHarnessEnabled", () => {
  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it("is disabled on production even when E2E_TEST is true", () => {
    vi.stubEnv("E2E_TEST", "true");
    vi.stubEnv("VERCEL_ENV", "production");
    expect(isE2eHarnessEnabled()).toBe(false);
  });

  it("is enabled when E2E_TEST is true outside production", () => {
    vi.stubEnv("E2E_TEST", "true");
    vi.stubEnv("VERCEL_ENV", "");
    expect(isE2eHarnessEnabled()).toBe(true);
  });
});

describe("isUidBypassEnabled", () => {
  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it("matches pre-production environments", async () => {
    const { isUidBypassEnabled } = await import("@/lib/dev/env-guard");
    vi.stubEnv("VERCEL_ENV", "preview");
    vi.stubEnv("NODE_ENV", "production");
    vi.stubEnv("E2E_TEST", "");
    expect(isUidBypassEnabled()).toBe(true);
  });

  it("is disabled on Vercel production", async () => {
    const { isUidBypassEnabled } = await import("@/lib/dev/env-guard");
    vi.stubEnv("VERCEL_ENV", "production");
    vi.stubEnv("NODE_ENV", "production");
    vi.stubEnv("E2E_TEST", "");
    expect(isUidBypassEnabled()).toBe(false);
  });
});
