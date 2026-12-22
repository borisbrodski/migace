import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vitest/config';

const source = (path: string) => fileURLToPath(new URL(path, import.meta.url));

export default defineConfig({
    resolve: {
        // The tests on a database use the sources of the other packages, so that nothing has to be built first.
        alias: {
            '@openbrod/migace-core': source('../core/src/index.ts'),
            '@openbrod/migace-postgresql': source('../databases/postgresql/src/index.ts'),
        },
    },
    test: {
        include: ['test/server/**/*.test.ts'],
        // Says which installed PostgreSQL the tests use, and fails on a computer without one.
        globalSetup: [source('../databases/postgresql/test/server/global-setup.ts')],
        testTimeout: 120_000,
        hookTimeout: 120_000,
    },
});
