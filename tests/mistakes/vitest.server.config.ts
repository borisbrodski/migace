import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vitest/config';

const source = (path: string) => fileURLToPath(new URL(path, import.meta.url));

/**
 * The scenarios of a release with a mistake on a real PostgreSQL, a part of "npm run test:server": every installation
 * of every scenario is played with the built mig and the Java runner, as a team and a host would do it.
 */
export default defineConfig({
    root: source('.'),
    resolve: {
        alias: {
            '@openbrod/migace-core': source('../../core/src/index.ts'),
            '@openbrod/migace-postgresql': source('../../databases/postgresql/src/index.ts'),
        },
    },
    test: {
        include: ['server.test.ts'],
        globalSetup: [source('../../databases/postgresql/test/server/global-setup.ts')],
        testTimeout: 600_000,
        hookTimeout: 600_000,
    },
});
