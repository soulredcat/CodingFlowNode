import { defineConfig } from '@playwright/test'
import { availableParallelism } from 'node:os'

// Every worker runs a browser of several processes, so half of the cores already keep a large machine busy.
const cores = availableParallelism()
const workers = Math.max(Math.min(cores, 4), Math.round(cores / 2))

export default defineConfig({
  testDir: 'tests',
  testMatch: '*.spec.ts',
  fullyParallel: true,
  workers,
  // On GitHub, the result itself names each test that failed and why.
  reporter: process.env.GITHUB_ACTIONS ? [['list'], ['github']] : 'list',
  outputDir: 'build/test-results',
  use: { baseURL: 'http://127.0.0.1:4196', viewport: { width: 1440, height: 900 } },
  webServer: {
    command: 'npm run preview -- --port 4196 --strictPort',
    url: 'http://127.0.0.1:4196',
    reuseExistingServer: false,
  },
})
