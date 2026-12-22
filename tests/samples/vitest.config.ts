import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vitest/config';

export default defineConfig({
    root: fileURLToPath(new URL('.', import.meta.url)),
    test: {
        include: ['**/*.test.ts'],
        // A build of a sample downloads its libraries the first time, and an application takes seconds to start.
        testTimeout: 900_000,
        hookTimeout: 900_000,
        // One build of a sample at a time: each starts Gradle and databases.
        fileParallelism: false,
    },
});
