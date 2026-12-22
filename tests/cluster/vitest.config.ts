import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vitest/config';

const source = (path: string) => fileURLToPath(new URL(path, import.meta.url));

/**
 * The tests on a cluster, "npm run test:cluster". They run on the hardware of a developer, on the cluster that
 * KUBECONFIG names, and are part of no other stage and not of the workflow.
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
        include: ['**/*.test.ts'],
        // Says which cluster the tests use, and stops without one.
        globalSetup: [source('./global-setup.ts')],
        // A rollout of three pods of a Java application takes minutes.
        testTimeout: 1_800_000,
        hookTimeout: 1_800_000,
        fileParallelism: false,
    },
});
