import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vitest/config';

const source = (path: string) => fileURLToPath(new URL(path, import.meta.url));

/** The tests against a real language model. Only `npm run test:llm` runs them; `npm test` and the workflow never do. */
export default defineConfig({
    root: source('.'),
    resolve: {
        alias: {
            '@migace/core': source('../../../core/src/index.ts'),
            '@migace/migql': source('../../../migql/src/api.ts'),
            '@migace/postgresql': source('../../../databases/postgresql/src/index.ts'),
        },
    },
    test: {
        include: ['**/*.llm-test.ts'],
        // A local model can be slow.
        testTimeout: 3_600_000,
    },
});
