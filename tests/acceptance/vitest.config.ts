import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vitest/config';

export default defineConfig({
    test: {
        include: [fileURLToPath(new URL('./**/*.test.ts', import.meta.url))],
        // The scenarios run the built command; the build comes first.
        globalSetup: [fileURLToPath(new URL('./global-setup.ts', import.meta.url))],
        testTimeout: 120_000,
        hookTimeout: 120_000,
    },
});
