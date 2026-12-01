import { defineConfig } from 'vitest/config'

export default defineConfig({
  test: {
    env: { NODE_ENV: 'test' },
    coverage: { include: ['src/**/*.js', 'api/**/*.js'] },
  },
})
