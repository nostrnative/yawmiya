import { defineConfig } from 'vitest/config';
import react from '@vitejs/plugin-react';
import path from 'path';

// Let jsdom provide localStorage instead of Node's native Web Storage global.
const execArgv = process.allowedNodeEnvironmentFlags.has(
  '--no-experimental-webstorage'
)
  ? ['--no-experimental-webstorage']
  : [];

export default defineConfig({
  plugins: [react()],
  resolve: {
    alias: {
      '@': path.resolve(__dirname, './src'),
    },
  },
  test: {
    environment: 'jsdom',
    setupFiles: ['./src/test/setup.ts'],
    include: ['src/**/*.{test,spec}.{ts,tsx}'],
    clearMocks: true,
    restoreMocks: true,
    poolOptions: {
      forks: { execArgv },
      threads: { execArgv },
    },
    coverage: {
      provider: 'v8',
      include: ['src/lib/**', 'src/hooks/**', 'src/components/accounts/**'],
      reporter: ['text', 'html'],
    },
  },
});
