import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vitest/config';

export default defineConfig({
    // The scenarios are found from their own folder: an absolute pattern has backslashes on Windows and finds nothing.
    root: fileURLToPath(new URL('.', import.meta.url)),
    test: {
        include: ['**/*.test.ts'],
        // A scenario that takes long is of the slow stage, "npm run test:slow": vitest.slow.config.ts.
        exclude: ['**/*.slow.test.ts'],
        // The scenarios run the built command; the build comes first.
        globalSetup: [fileURLToPath(new URL('./global-setup.ts', import.meta.url))],
        testTimeout: 120_000,
        hookTimeout: 120_000,
    },
});
