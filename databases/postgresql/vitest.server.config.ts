import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vitest/config';

export default defineConfig({
    resolve: {
        // Tests use the sources of core/, so that core/ does not have to be built first.
        alias: { '@openbrod/migace-core': fileURLToPath(new URL('../../core/src/index.ts', import.meta.url)) },
    },
    test: {
        include: ['test/server/**/*.test.ts'],
        // Says which installed PostgreSQL the tests use, and fails on a computer without one.
        globalSetup: ['test/server/global-setup.ts'],
        testTimeout: 60_000,
        hookTimeout: 60_000,
    },
});
