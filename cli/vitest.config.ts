import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vitest/config';

const source = (path: string) => fileURLToPath(new URL(path, import.meta.url));

export default defineConfig({
    resolve: {
        // The tests use the sources of the other packages, so that nothing has to be built first.
        alias: {
            '@migace/core': source('../core/src/index.ts'),
            '@migace/migql': source('../migql/src/api.ts'),
            '@migace/postgresql': source('../databases/postgresql/src/index.ts'),
        },
    },
    test: {
        include: ['test/**/*.test.ts'],
        // A scenario of mig test starts several databases.
        testTimeout: 120_000,
    },
});
