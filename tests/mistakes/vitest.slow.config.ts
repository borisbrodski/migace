import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vitest/config';

const source = (path: string) => fileURLToPath(new URL(path, import.meta.url));

/**
 * The part of the scenarios of a release with a mistake that needs no server, a part of "npm run test:slow": the
 * proofs of `mig test` on the project with the mistake and on the project with the repair, with the built mig.
 */
export default defineConfig({
    root: source('.'),
    test: {
        include: ['proof.slow.test.ts'],
        // The scenarios run the built command; the build comes first.
        globalSetup: [source('../acceptance/global-setup.ts')],
        testTimeout: 600_000,
        hookTimeout: 600_000,
    },
});
