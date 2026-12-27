/**
 * Dev/preview-only feature gate for pre-production tooling (test-matrix,
 * clear week schedule, etc.).
 *
 * Client-safe (no server imports) so the shell can gate the panel and the API
 * route can 404 with the same predicate.
 *
 * - Playwright (`E2E_TEST=true`): enabled so pre-prod tools can be covered.
 * - On Vercel: enabled for every deployment except `production`.
 * - Locally: enabled unless this is a production build (`NODE_ENV=production`).
 */
export function isVercelProduction(): boolean {
  return process.env.VERCEL_ENV?.trim() === "production";
}

function parseEnvFlag(value: string | undefined): boolean | null {
  const flag = value?.trim().toLowerCase();
  if (!flag) {
    return null;
  }
  if (flag === "false" || flag === "0" || flag === "off") {
    return false;
  }
  if (flag === "true" || flag === "1" || flag === "on") {
    return true;
  }
  return null;
}

export function isDevOrPreviewEnvironment(): boolean {
  if (isVercelProduction()) {
    return false;
  }
  if (process.env.E2E_TEST === "true") {
    return true;
  }
  const vercelEnv = process.env.VERCEL_ENV?.trim();
  if (vercelEnv) {
    return true;
  }
  return process.env.NODE_ENV !== "production";
}

/**
 * Test-matrix quick-switch mints privileged sessions and must not be reachable
 * on public Vercel preview URLs unless explicitly opted in.
 *
 * - Local dev (no VERCEL_ENV): enabled when {@link isDevOrPreviewEnvironment}.
 * - Playwright (`E2E_TEST=true`): enabled.
 * - Vercel preview/development: only when `HQ_DEV_TEST_MATRIX_SWITCH` is on.
 */
export function isTestMatrixSwitchEnabled(): boolean {
  if (!isDevOrPreviewEnvironment()) {
    return false;
  }
  if (process.env.E2E_TEST === "true") {
    return true;
  }
  if (!process.env.VERCEL_ENV?.trim()) {
    return true;
  }
  return parseEnvFlag(process.env.HQ_DEV_TEST_MATRIX_SWITCH) === true;
}

/**
 * Internal Playwright OAuth shims (`/api/internal/e2e/**`). Requires
 * `E2E_TEST=true` and refuses production even if the flag is mis-set.
 */
export function isE2eHarnessEnabled(): boolean {
  return process.env.E2E_TEST === "true" && !isVercelProduction();
}

/**
 * Pre-production Last War UID stubs for onboarding and manual QA.
 * Disabled on Vercel production; enabled on preview/dev and local non-prod builds.
 */
export function isUidBypassEnabled(): boolean {
  return isDevOrPreviewEnvironment();
}