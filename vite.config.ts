import react from '@vitejs/plugin-react'
import { defineConfig } from 'vitest/config'

// BASE_PATH задаёт GitHub Actions: '/<имя-репозитория>/' для GitHub Pages.
export default defineConfig({
  base: process.env.BASE_PATH ?? '/',
  plugins: [react()],
  test: {
    include: ['src/**/*.test.ts'],
  },
})
