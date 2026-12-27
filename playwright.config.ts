import { defineConfig } from '@playwright/test';

export default defineConfig({
  timeout: 15_000,
  workers: 6,
  fullyParallel: true,
  reporter: 'list',
  outputDir: 'test-results',
  use: { actionTimeout: 5_000 },
  projects: [
    { name: 'e2e', testDir: 'tests/e2e' },
    { name: 'packaged', testDir: 'tests/packaged', timeout: 60_000 },
    { name: 'landing', testDir: 'tests/landing', use: { channel: 'msedge' } },
  ],
});
