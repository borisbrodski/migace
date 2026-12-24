import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vitest/config';

/** The tests of the code of the extension that needs no VS Code. They run in the fast stage, with the Vitest of the repository. */
export default defineConfig({
    test: {
        root: fileURLToPath(new URL('.', import.meta.url)),
        include: ['test/unit/**/*.test.ts'],
    },
});
