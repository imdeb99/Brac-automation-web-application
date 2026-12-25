import { defineConfig } from "@playwright/test";
import { mkdtempSync } from "fs";
import { tmpdir } from "os";
import { join } from "path";

const PORT = 3100; // never 3000: that is where a developer's own server and real data live
// Workers re-read this file, so the directory is created once and shared through the environment.
process.env.E2E_DATA_DIR ??= mkdtempSync(join(tmpdir(), "kisti-e2e-"));

export default defineConfig({
  testDir: "tests/e2e",
  testMatch: "*.spec.ts",
  fullyParallel: true,
  workers: 4,
  timeout: 30_000,
  expect: { timeout: 7_000 },
  reporter: "list",
  use: { baseURL: `http://localhost:${PORT}`, actionTimeout: 7_000, trace: "retain-on-failure" },
  webServer: {
    command: "node --import tsx --import ./tests/e2e/mockGoogle.ts src/server.ts",
    url: `http://localhost:${PORT}/healthz`,
    reuseExistingServer: false,
    env: {
      PORT: String(PORT),
      DATA_DIR: process.env.E2E_DATA_DIR,
      ADMIN_PASSWORD: "e2e-admin-pass",
      TRUST_PROXY: "loopback", // lets the login-limiter test use its own client IP
      LOG_LEVEL: "warn",
    },
  },
});
