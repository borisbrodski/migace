import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vitest/config';

export default defineConfig({
    root: fileURLToPath(new URL('.', import.meta.url)),
    test: {
        include: ['**/*.test.ts'],
        // The package is built first. Installing it asks the npm registry for its dependencies.
        globalSetup: [fileURLToPath(new URL('./global-setup.ts', import.meta.url))],
        testTimeout: 300_000,
        hookTimeout: 600_000,
    },
});
