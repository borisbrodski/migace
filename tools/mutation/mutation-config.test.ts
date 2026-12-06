import { fileURLToPath } from 'node:url';
import { afterEach, describe, expect, test, vi } from 'vitest';

const CONFIG = fileURLToPath(new URL('../../stryker.config.mjs', import.meta.url));

async function configWith(env: Record<string, string | undefined>) {
    vi.resetModules();
    for (const [name, value] of Object.entries(env)) {
        vi.stubEnv(name, value);
    }
    return (await import(`${CONFIG}?${Math.random()}`)).default as Record<string, unknown> & { mutate: string[] };
}

afterEach(() => vi.unstubAllEnvs());

// M4.4-AC-32
describe('Mutation testing on a computer with limited memory', () => {
    test('runs two test processes, unless the setting says otherwise', async () => {
        expect((await configWith({ MIGACE_MUTATION_PROCESSES: undefined })).concurrency).toBe(2);
        expect((await configWith({ MIGACE_MUTATION_PROCESSES: '6' })).concurrency).toBe(6);
    });

    test('uses its earlier results again, so that only changed code is tested', async () => {
        expect(await configWith({ MIGACE_MUTATION_PACKAGE: undefined })).toMatchObject({ incremental: true, incrementalFile: 'reports/mutation/all/incremental.json' });
    });

    test.each([
        ['core', ['core/src/**/*.ts']],
        ['migql', ['migql/src/**/*.ts', 'migql/generators/**/*.ts', '!migql/src/generated/**', '!migql/src/actions/descriptions.ts',
            '!migql/generators/postgresql/built-in-functions.ts']],
        ['postgresql', ['databases/postgresql/src/**/*.ts', '!databases/postgresql/src/temporary-server.ts']],
        // M5.5-AC-16
        ['cli', ['cli/src/**/*.ts']],
    ])('every package can be run alone: %s', async (name, mutate) => {
        const config = await configWith({ MIGACE_MUTATION_PACKAGE: name });

        expect(config.mutate).toEqual(mutate);
        expect(config).toMatchObject({ incrementalFile: `reports/mutation/${name}/incremental.json`, jsonReporter: { fileName: `reports/mutation/${name}/mutation.json` } });
    });

    test('a list of files takes the place of the files of the package', async () => {
        const config = await configWith({ MIGACE_MUTATION_PACKAGE: 'core', MIGACE_MUTATION_FILES: 'core/src/a.ts\ncore/src/b.ts' });

        expect(config.mutate).toEqual(['core/src/a.ts', 'core/src/b.ts']);
    });

    test('a folder of reports takes the place of the folder of the package', async () => {
        const config = await configWith({ MIGACE_MUTATION_PACKAGE: 'core', MIGACE_MUTATION_REPORTS: '/work/chunks/core-1' });

        expect(config).toMatchObject({
            incrementalFile: '/work/chunks/core-1/incremental.json',
            jsonReporter: { fileName: '/work/chunks/core-1/mutation.json' },
            htmlReporter: { fileName: '/work/chunks/core-1/mutation.html' },
        });
    });

    test('runs all tests, not only those that import a changed file: a file with types only has none, and tests of other packages reach code too', async () => {
        expect((await configWith({ MIGACE_MUTATION_PACKAGE: 'core' })).vitest).toMatchObject({ related: false });
    });

    test('an unknown package is an error that lists the packages', async () => {
        await expect(configWith({ MIGACE_MUTATION_PACKAGE: 'website' })).rejects.toThrow('Unknown package "website" for mutation testing. The packages: core, migql, postgresql, cli.');
    });
});
