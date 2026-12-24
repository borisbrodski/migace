import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vitest/config';

const source = (path: string) => fileURLToPath(new URL(path, import.meta.url));

export default defineConfig({
    resolve: {
        // The tests use the sources of the other packages, so that nothing has to be built first.
        alias: {
            '@openbrod/migace-core': source('../core/src/index.ts'),
            // The more exact name first: an alias also takes what starts with it.
            '@openbrod/migace-migql/server': source('../migql/src/lsp/server.ts'),
            '@openbrod/migace-migql': source('../migql/src/api.ts'),
            '@openbrod/migace-postgresql': source('../databases/postgresql/src/index.ts'),
        },
    },
    test: {
        include: ['test/**/*.test.ts'],
        // The slow stage has its own configuration, vitest.slow.config.ts. A real language model is asked by "npm run test:llm".
        exclude: ['test/**/*.slow.test.ts', 'test/llm-real/**'],
        // A scenario of mig test starts several databases.
        testTimeout: 120_000,
    },
});
