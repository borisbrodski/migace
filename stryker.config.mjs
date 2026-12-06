// Mutation testing: Stryker changes the sources in small ways and runs the tests against every change.
// A change that no test notices "survives": there the tests would not flag a broken implementation.
// Run it with "npm run test:mutation", or one package with "npm run test:mutation:core" and the like.
// It takes long and is no part of "npm test".
//
// Settings, as environment variables:
//   MIGACE_MUTATION_PROCESSES  the number of test processes; default 2. Each one starts databases in memory.
//   MIGACE_MUTATION_PACKAGE    core, migql, postgresql or cli; default all of them.
//   MIGACE_MUTATION_FILES      the files to change, one per line, in place of all files of the package.
//   MIGACE_MUTATION_REPORTS    the folder of the reports and of the earlier results, in place of reports/mutation/<package>.
// tools/mutation/full-run.mjs sets the last two: it runs a package in parts, so that a stopped run can go on.

export const PACKAGES = {
    core: ['core/src/**/*.ts'],
    migql: [
        'migql/src/**/*.ts',
        'migql/generators/**/*.ts',
        // Written by Langium from the grammar.
        '!migql/src/generated/**',
        // Written from the construct.md files; a test compares it with them.
        '!migql/src/actions/descriptions.ts',
        // Written by tools/postgresql-functions.mjs from the catalogue of PostgreSQL; tests compare it with PGlite and the servers.
        '!migql/generators/postgresql/built-in-functions.ts',
    ],
    postgresql: [
        'databases/postgresql/src/**/*.ts',
        // Tested in the server stage, on a real PostgreSQL.
        '!databases/postgresql/src/temporary-server.ts',
    ],
    cli: ['cli/src/**/*.ts'],
};

const name = process.env.MIGACE_MUTATION_PACKAGE || 'all';
if (name !== 'all' && !(name in PACKAGES)) {
    throw new Error(`Unknown package "${name}" for mutation testing. The packages: ${Object.keys(PACKAGES).join(', ')}.`);
}
const files = process.env.MIGACE_MUTATION_FILES?.split('\n').filter(file => file !== '');
const mutate = files ?? (name === 'all' ? Object.values(PACKAGES).flat() : PACKAGES[name]);
const reports = process.env.MIGACE_MUTATION_REPORTS || `reports/mutation/${name}`;

export default {
    testRunner: 'vitest',
    vitest: { configFile: 'vitest.coverage.config.ts', related: false },
    mutate,
    // The pages of the website stay: tests of migql/ read their examples.
    ignorePatterns: ['website/node_modules', 'website/dist', 'website/.astro', 'clients/java', 'coverage', 'reports', '**/out'],
    // The tests run through Vite, which does not check types. Without this, Stryker writes a comment into files that a test compares.
    disableTypeChecks: false,
    coverageAnalysis: 'perTest',
    // Every test process starts databases in memory. Four of them used up most of the memory of a 16 GB computer.
    concurrency: Number(process.env.MIGACE_MUTATION_PROCESSES || 2),
    // The results of the last run are used again: only changed code and changed tests are run.
    incremental: true,
    incrementalFile: `${reports}/incremental.json`,
    // Changes to code that runs once when a file is loaded would need every test for each change.
    ignoreStatic: true,
    reporters: ['progress', 'json', 'html'],
    jsonReporter: { fileName: `${reports}/mutation.json` },
    htmlReporter: { fileName: `${reports}/mutation.html` },
    tempDirName: '.stryker-tmp',
    timeoutMS: 30000,
    // The first run of all tests, with every mutant instrumented, takes longer than the default of 5 minutes since the tests of cli/.
    dryRunTimeoutMinutes: 30,
    thresholds: { high: 90, low: 80, break: null },
};
