import { defineConfig } from '@playwright/test'
export default defineConfig({
  testDir: 'tests',
  testMatch: '*.spec.ts',
  reporter: 'list',
  outputDir: 'build/test-results',
  use: { baseURL: 'http://127.0.0.1:4196', viewport: { width: 1440, height: 900 } },
  webServer: {
    command: 'npm run preview -- --port 4196 --strictPort',
    url: 'http://127.0.0.1:4196',
    reuseExistingServer: false,
  },
})
