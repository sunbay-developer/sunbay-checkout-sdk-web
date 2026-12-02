import { defineConfig } from 'vitest/config';

export default defineConfig({
    esbuild: { jsx: 'automatic' },
    test: {
        include: ['test/**/*.test.{ts,tsx}'],
        environment: 'jsdom',
        setupFiles: ['test/setup.ts'],
        typecheck: { enabled: true, include: ['test/**/*.test-d.ts'] },
    },
});
