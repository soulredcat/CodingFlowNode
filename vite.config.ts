import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import { notices } from './desktop/main/notices.mjs'

export default defineConfig({
  root: 'web',
  base: './',
  plugins: [react(), notices()],
  build: { outDir: '../build/web', emptyOutDir: true },
  server: { host: '127.0.0.1', fs: { strict: true } },
})
