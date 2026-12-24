import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vitest/config';

const source = (path: string) => fileURLToPath(new URL(path, import.meta.url));

export default defineConfig({
    resolve: {
        // A test that runs a command uses the sources of the packages, so that nothing has to be built first.
        alias: {
            '@openbrod/migace-core': source('../core/src/index.ts'),
            // The more exact name first: an alias also takes what starts with it.
            '@openbrod/migace-migql/server': source('../migql/src/lsp/server.ts'),
            '@openbrod/migace-migql': source('../migql/src/api.ts'),
            '@openbrod/migace-postgresql': source('../databases/postgresql/src/index.ts'),
        },
    },
    test: {
        root: source('.'),
        include: ['**/*.test.ts'],
    },
});
