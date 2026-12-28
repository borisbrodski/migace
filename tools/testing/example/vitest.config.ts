import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vitest/config';

/** For the test of the helper for temporary folders alone: it runs the one file of this folder as a test file of its own. */
export default defineConfig({
    test: {
        root: fileURLToPath(new URL('.', import.meta.url)),
        include: ['*.example.ts'],
    },
});
