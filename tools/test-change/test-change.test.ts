import * as fs from 'node:fs';
import * as path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, test } from 'vitest';
// @ts-expect-error: a module of the tools, written in JavaScript
import { changedFiles, lintable, picks, report, RUNS, TABLE, vitestCalls } from './test-change.mjs';

const root = fileURLToPath(new URL('../..', import.meta.url));

interface Picks {
    runs: Array<{ run: string, files: string[] }>
    commands: Array<{ command: string, folder: string }>
    slow: string[]
    left: Array<{ what: string, files: string[] }>
    unplaced: string[]
}

/** A repository that has the given files, and in which a choice by imports gives what the test says. */
function repository(files: string[], related: Record<string, string[]> = {}) {
    return {
        exists: (asked: string) => files.some(file => file === asked || file.startsWith(asked.endsWith('/') ? asked : `${asked}/`)),
        testFiles: (folder: string) => files.filter(file => file.startsWith(folder) && file.endsWith('.test.ts')).sort(),
        related: (run: string, changed: string[]) => changed.flatMap(file => related[`${run}: ${file}`] ?? []),
    };
}

const SHOP = [
    'core/src/schema/canonical.ts', 'core/test/canonical.test.ts', 'core/test/names.test.ts',
    'migql/src/validation/narrower-type.ts', 'migql/test/validation/types.test.ts', 'migql/test/validation/structure.test.ts',
    'migql/src/lsp/server.ts', 'migql/test/lsp/hover.test.ts',
    'migql/src/settled.ts', 'migql/test/settled/settled.test.ts',
    'migql/src/written-name.ts', 'migql/test/written-name.test.ts',
    'migql/src/model/uid.ts',
    'migql/generators/postgresql/calls.ts', 'migql/generators/postgresql/plan.ts',
    'migql/test/generator/catalogue.test.ts', 'migql/test/generator/expected-files.test.ts', 'migql/test/generator/spellings.test.ts',
    'migql/test/plan/plan.test.ts', 'migql/test/plan/calls.test.ts',
    'migql/constructs/create-table/generated/postgresql.sql', 'migql/test/constructs/catalogue.test.ts',
    'migql/grammar/migql.langium', 'migql/test/parser/actions.test.ts', 'migql/test/lexer/values.test.ts', 'migql/test/linking/let.test.ts',
    'migql/test/server/locks.test.ts', 'migql/test/script/phases.test.ts',
    'databases/postgresql/src/script.ts', 'databases/postgresql/src/names.ts', 'databases/postgresql/test/names.test.ts',
    'cli/src/make/changes.ts', 'cli/test/make/changes.test.ts', 'cli/test/make/round-trip.slow.test.ts',
    'cli/src/settings.ts', 'cli/test/settings.test.ts',
    'cli/src/ha-proof.ts', 'cli/test/ha-proof.slow.test.ts',
    'cli/src/paint.ts',
    'examples/bookshop/snippets/add-language.migql.yaml', 'tests/mistakes/scenarios/divide-by-zero/scenario.yaml', 'samples/spring-boot/build.gradle.kts',
    'tests/samples/runner-download.test.ts', 'tests/acceptance/switching.test.ts',
    'clients/java/src/main/java/org/openbrod/migace/Main.java', 'clients/gradle/src/main/kotlin/MigAcePlugin.kt',
    'clients/kubernetes/chart/templates/job.yaml', 'tools/kubernetes/chart.test.ts',
    'editors/vscode/src/project.ts', 'editors/vscode/test/unit/project.test.ts', 'editors/vscode/test/e2e/suite.test.ts',
    'tools/stage.mjs', 'tools/stage/stage.mjs', 'tools/stage/stage.test.ts', 'tools/stages/stages.test.ts', 'tools/with-env.mjs',
    'tools/website/pages.ts', 'tools/website/pages.test.ts', 'tools/website/two-views.test.ts',
    'MIG-Ace-vault/roadmap.md', 'website/src/pages/docs/host/index.md', 'website/src/lib/nav.ts', 'migql/test/examples/website.test.ts',
    'tools/samples/page.test.ts', 'tools/mistakes/pages.test.ts',
    '.github/workflows/build.yml', 'package.json', 'CLAUDE.md', 'version.txt',
    'migql/test/examples/website-examples.ts', 'migql/test/support.ts', 'tests/mistakes/scenarios.ts', 'tools/mistakes/scenario.test.ts', 'editors/vscode/test/e2e/run.mjs', 'tests/samples/support.ts',
];

const picked = (changed: string[], related: Record<string, string[]> = {}) => picks(changed, repository(SHOP, related)) as Picks;
const runs = (changed: string[], related: Record<string, string[]> = {}) => Object.fromEntries(picked(changed, related).runs.map(run => [run.run, run.files]));

// M7.20-AC-01
describe('The tests that a changed file picks, by the first row of the table that fits', () => {
    test('a test file picks itself, in the run of its package', () => {
        expect(runs(['migql/test/validation/types.test.ts', 'tools/stage/stage.test.ts', 'core/test/names.test.ts'])).toEqual({
            core: ['core/test/names.test.ts'], migql: ['migql/test/validation/types.test.ts'], tools: ['tools/stage/stage.test.ts'],
        });
    });

    test('a slow test file is listed and not run; a test of a server, of the samples or of a real editor is left to the workflow', () => {
        const found = picked(['cli/test/make/round-trip.slow.test.ts', 'migql/test/server/locks.test.ts', 'tests/samples/runner-download.test.ts', 'editors/vscode/test/e2e/suite.test.ts']);

        expect(found.runs).toEqual([]);
        expect(found.slow).toEqual(['cli/test/make/round-trip.slow.test.ts']);
        expect(found.left).toEqual([{ what: 'a test outside the fast stage', files: ['editors/vscode/test/e2e/suite.test.ts', 'migql/test/server/locks.test.ts', 'tests/samples/runner-download.test.ts'] }]);
        expect(found.unplaced).toEqual([]);
    });

    test('a test file that was deleted picks nothing', () => {
        const found = picked(['migql/test/validation/gone.test.ts']);

        expect([found.runs, found.slow, found.left, found.unplaced]).toEqual([[], [], [], []]);
    });

    test('a source file of an area picks the test folder of that area', () => {
        expect(runs(['migql/src/validation/narrower-type.ts'])).toEqual({ migql: ['migql/test/validation/structure.test.ts', 'migql/test/validation/types.test.ts'] });
        expect(runs(['migql/src/lsp/server.ts'])).toEqual({ migql: ['migql/test/lsp/hover.test.ts'] });
    });

    test('a file of core/ picks all of core/, and in migql/ what the imports reach', () => {
        expect(runs(['core/src/schema/canonical.ts'], { 'migql: core/src/schema/canonical.ts': ['migql/test/plan/plan.test.ts'] })).toEqual({
            core: ['core/test/canonical.test.ts', 'core/test/names.test.ts'], migql: ['migql/test/plan/plan.test.ts'],
        });
    });

    test('a file of the generators picks what the imports reach, when that is at most thirty files', () => {
        const reached = Array.from({ length: 30 }, (_, index) => `migql/test/plan/reached-${String(index).padStart(2, '0')}.test.ts`);

        expect(runs(['migql/generators/postgresql/calls.ts'], { 'migql: migql/generators/postgresql/calls.ts': reached })).toEqual({ migql: reached });
    });

    test('and the folders of the generator and of the plan when the imports reach more', () => {
        const reached = Array.from({ length: 31 }, (_, index) => `migql/test/lsp/reached-${index}.test.ts`);

        expect(runs(['migql/generators/postgresql/plan.ts'], { 'migql: migql/generators/postgresql/plan.ts': reached })).toEqual({
            migql: ['migql/test/generator/catalogue.test.ts', 'migql/test/generator/expected-files.test.ts', 'migql/test/generator/spellings.test.ts', 'migql/test/plan/calls.test.ts', 'migql/test/plan/plan.test.ts'],
        });
    });

    test('a file of a construct, such as its expected SQL, picks the tests of the constructs', () => {
        expect(runs(['migql/constructs/create-table/generated/postgresql.sql'])).toEqual({
            migql: ['migql/test/constructs/catalogue.test.ts', 'migql/test/generator/catalogue.test.ts', 'migql/test/generator/expected-files.test.ts'],
        });
    });

    test('the grammar picks the parser, the lexer and the linking', () => {
        expect(runs(['migql/grammar/migql.langium'])).toEqual({ migql: ['migql/test/lexer/values.test.ts', 'migql/test/linking/let.test.ts', 'migql/test/parser/actions.test.ts'] });
    });

    test('a file of cli/src/make/ picks the fast files of cli/test/make/ and lists the slow ones', () => {
        const found = picked(['cli/src/make/changes.ts']);

        expect(found.runs).toEqual([{ run: 'cli', files: ['cli/test/make/changes.test.ts'] }]);
        expect(found.slow).toEqual(['cli/test/make/round-trip.slow.test.ts']);
    });

    test('another source file of a package picks the test file or the test folder of the same name', () => {
        expect(runs(['cli/src/settings.ts', 'migql/src/settled.ts', 'migql/src/written-name.ts', 'databases/postgresql/src/names.ts'])).toEqual({
            'migql': ['migql/test/settled/settled.test.ts', 'migql/test/written-name.test.ts'], 'databases/postgresql': ['databases/postgresql/test/names.test.ts'], 'cli': ['cli/test/settings.test.ts'],
        });
        expect(picked(['cli/src/ha-proof.ts'])).toMatchObject({ runs: [], slow: ['cli/test/ha-proof.slow.test.ts'], unplaced: [] });
    });

    test('a source file whose tests have another name is in the table by its name', () => {
        expect(runs(['databases/postgresql/src/script.ts'])).toEqual({ migql: ['migql/test/script/phases.test.ts'] });
    });

    // Found on 27 December: a change of the script passed its tests in memory and failed five tests on a real server.
    test('the script of the database names the tests on a real server as left to the workflow, because they see every change of it', () => {
        expect(picked(['databases/postgresql/src/script.ts']).left).toEqual([
            { what: 'the tests on a real server and the scenarios of a mistake, which see every change of the script (npm run test:server)', files: ['databases/postgresql/src/script.ts'] },
        ]);
    });

    test('the bookshop, a scenario of a mistake and a sample pick nothing and are named as left to the workflow', () => {
        const found = picked(['examples/bookshop/snippets/add-language.migql.yaml', 'tests/mistakes/scenarios/divide-by-zero/scenario.yaml', 'samples/spring-boot/build.gradle.kts']);

        expect(found.runs).toEqual([]);
        expect(found.left).toEqual([
            { what: 'the bookshop', files: ['examples/bookshop/snippets/add-language.migql.yaml'] },
            { what: 'the samples', files: ['samples/spring-boot/build.gradle.kts'] },
            { what: 'the scenarios of a release with a mistake', files: ['tests/mistakes/scenarios/divide-by-zero/scenario.yaml'] },
        ]);
    });

    test('the Java runner and the Gradle plugin run the tests of their build, once each', () => {
        expect(picked(['clients/java/src/main/java/org/openbrod/migace/Main.java', 'clients/java/build.gradle', 'clients/gradle/src/main/kotlin/MigAcePlugin.kt']).commands).toEqual([
            { command: 'node tools/java.mjs --in clients/java test', folder: '.' }, { command: 'node tools/java.mjs --in clients/gradle test', folder: '.' },
        ]);
    });

    test('a source file of the extension runs the tests of the extension that need no VS Code', () => {
        expect(picked(['editors/vscode/src/project.ts']).commands).toEqual([{ command: 'npm run test:editor', folder: '.' }]);
        expect(runs(['editors/vscode/test/unit/project.test.ts'])).toEqual({ editor: ['editors/vscode/test/unit/project.test.ts'] });
    });

    test('a file of tools/ picks the test file of the same name, wherever it is, or else the tests of its folder', () => {
        expect(runs(['tools/stage.mjs'])).toEqual({ tools: ['tools/stage/stage.test.ts'] });
        expect(runs(['tools/stage/stage.mjs'])).toEqual({ tools: ['tools/stage/stage.test.ts'] });
        expect(runs(['tools/website/pages.ts'])).toEqual({ tools: ['tools/website/pages.test.ts'] });
        expect(runs(['tools/website/sorted.ts'])).toEqual({ tools: ['tools/website/pages.test.ts', 'tools/website/two-views.test.ts'] });
        expect(runs(['tools/stages.mjs'])).toEqual({ tools: ['tools/stages/stages.test.ts'] });
        expect(picked(['tools/with-env.mjs']).unplaced).toEqual(['tools/with-env.mjs']);
    });

    test('the vault picks nothing; a page of the website picks the tests that read the pages', () => {
        const vault = picked(['MIG-Ace-vault/roadmap.md', 'CLAUDE.md']);

        expect([vault.runs, vault.commands, vault.left, vault.unplaced]).toEqual([[], [], [], []]);
        expect(runs(['website/src/pages/docs/host/index.md'])).toEqual({
            migql: ['migql/test/examples/website.test.ts'], tools: ['tools/mistakes/pages.test.ts', 'tools/samples/page.test.ts', 'tools/website/pages.test.ts', 'tools/website/two-views.test.ts'],
        });
        expect(runs(['website/src/lib/nav.ts'])).toEqual({ tools: ['tools/website/pages.test.ts', 'tools/website/two-views.test.ts'] });
    });

    // Found on 28 December: M7.19 was marked done, two of its criteria had no test and no line in the list by hand, and the small set ran nothing.
    test('a spec picks the check of the criteria, which reads the status of every spec', () => {
        const repo = repository([...SHOP, 'tools/criteria/criteria.test.ts']);
        const tools = (file: string) => (picks([file], repo) as Picks).runs.find(run => run.run === 'tools')?.files ?? [];

        expect(tools('MIG-Ace-vault/specs/m7-19-waiting-for-a-run.md')).toEqual(['tools/criteria/criteria.test.ts']);
        expect(tools('MIG-Ace-vault/specs/README.md')).toEqual(['tools/criteria/criteria.test.ts']);
        expect(tools('MIG-Ace-vault/journal/2026-12-27-m7-19-waiting-for-a-run.md')).toEqual([]);
    });

    test('the chart picks its test in tools/, and the workflow or the scripts of the root pick all of tools/', () => {
        expect(runs(['clients/kubernetes/chart/templates/job.yaml'])).toEqual({ tools: ['tools/kubernetes/chart.test.ts'] });
        expect(runs(['.github/workflows/build.yml']).tools).toHaveLength(8);
        expect(runs(['package.json']).tools).toHaveLength(8);
    });

    test('a helper of the tests picks the tests of its folder; a helper of a whole package is left to the workflow', () => {
        expect(runs(['migql/test/examples/website-examples.ts'])).toEqual({ migql: ['migql/test/examples/website.test.ts'] });
        expect(picked(['migql/test/support.ts'])).toMatchObject({ runs: [], left: [{ what: 'a helper of every test of a package', files: ['migql/test/support.ts'] }] });
    });

    test('the code that plays the scenarios of a mistake picks its tests in tools/; the tests in VS Code and of the samples are left to the workflow', () => {
        const found = picked(['tests/mistakes/scenarios.ts', 'editors/vscode/test/e2e/run.mjs', 'tests/samples/support.ts', 'tests/acceptance/expected/bookshop-migration-script-pg.sql']);

        expect(found.runs).toEqual([{ run: 'tools', files: ['tools/mistakes/pages.test.ts', 'tools/mistakes/scenario.test.ts'] }]);
        expect(found.left).toEqual([
            { what: 'the acceptance tests, which build the tool first', files: ['tests/acceptance/expected/bookshop-migration-script-pg.sql'] },
            { what: 'the scenarios of a release with a mistake', files: ['tests/mistakes/scenarios.ts'] },
            { what: 'the tests in VS Code', files: ['editors/vscode/test/e2e/run.mjs'] },
            { what: 'the tests of the samples, of the package and of a cluster', files: ['tests/samples/support.ts'] },
        ]);
        expect(found.unplaced).toEqual([]);
    });

    test('a file that no row places is named, and so is a source file without a test of its name', () => {
        expect(picked(['version.txt', 'cli/src/paint.ts', 'migql/src/model/uid.ts']).unplaced).toEqual(['cli/src/paint.ts', 'migql/src/model/uid.ts', 'version.txt']);
    });

    test('a test that several changed files pick runs once, and the runs come in the order of the fast stage', () => {
        const found = picked(['tools/stage.mjs', 'tools/stage/stage.test.ts', 'migql/src/lsp/server.ts', 'core/test/names.test.ts']);

        expect(found.runs).toEqual([
            { run: 'core', files: ['core/test/names.test.ts'] }, { run: 'migql', files: ['migql/test/lsp/hover.test.ts'] }, { run: 'tools', files: ['tools/stage/stage.test.ts'] },
        ]);
    });

    // Found on 27 December: a change of the script left two files of breaks behind, and the small set did not see it.
    test('a source file picks the tests of the files of deliberate breaks too, which name texts of the sources', () => {
        const repo = repository([...SHOP, 'tools/break-series/series.test.ts', 'tools/break-series/break-series.test.ts', 'clients/java/src/main/java/org/openbrod/migace/Main.java']);
        const tools = (file: string) => (picks([file], repo) as Picks).runs.find(run => run.run === 'tools')?.files ?? [];

        expect(tools('databases/postgresql/src/script.ts')).toEqual(['tools/break-series/break-series.test.ts', 'tools/break-series/series.test.ts']);
        expect(tools('clients/java/src/main/java/org/openbrod/migace/Main.java')).toEqual(['tools/break-series/break-series.test.ts', 'tools/break-series/series.test.ts']);
        expect(tools('MIG-Ace-vault/roadmap.md')).toEqual([]);
        expect(tools('website/src/pages/docs/host/index.md')).not.toContain('tools/break-series/series.test.ts');
        // A source file that was deleted picks them through nothing: the tests of the breaks run with the next change.
        expect(tools('cli/src/gone.ts')).toEqual([]);
    });

    test('every row of the table has a name, and a folder or file that a row names exists in this repository', () => {
        const named = (TABLE as Array<{ name: string, picks: Array<{ tests?: string, otherwise?: string[] }> }>)
            .flatMap(row => row.picks.flatMap(pick => [pick.tests, ...(pick.otherwise ?? [])]))
            .filter((target): target is string => target !== undefined && !target.includes('$'));

        expect((TABLE as Array<{ name: string }>).every(row => row.name.length > 0)).toBe(true);
        expect(named.length).toBeGreaterThan(10);
        expect(named.filter(target => !fs.existsSync(path.join(root, target)))).toEqual([]);
    });
});

// M7.20-AC-01
describe('What the script runs', () => {
    test('one call of Vitest for each package, from the fast configuration, with the picked files relative to its folder', () => {
        const found = picked(['core/test/names.test.ts', 'migql/src/lsp/server.ts', 'tools/stage.mjs', 'editors/vscode/test/unit/project.test.ts']);

        expect(vitestCalls(found)).toEqual([
            { name: 'core', folder: 'core', command: 'npx vitest run test/names.test.ts' },
            { name: 'migql', folder: 'migql', command: 'npx vitest run test/lsp/hover.test.ts' },
            { name: 'tools', folder: '.', command: 'npx vitest run --config tools/vitest.config.ts tools/stage/stage.test.ts' },
            { name: 'editor', folder: '.', command: 'npx vitest run --config editors/vscode/vitest.config.ts editors/vscode/test/unit/project.test.ts' },
        ]);
    });

    test('the runs are those of the fast stage, with the configuration that "npm test" uses for each', () => {
        const scripts = (JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8')) as { scripts: Record<string, string> }).scripts;
        const byScript = (RUNS as Array<{ name: string, config?: string, script?: string }>).filter(run => run.script !== undefined);

        expect((RUNS as Array<{ name: string }>).map(run => run.name)).toEqual(['core', 'migql', 'databases/postgresql', 'cli', 'tools', 'editor', 'acceptance']);
        expect(byScript.map(run => scripts[run.script!])).toEqual(byScript.map(run => `vitest run --config ${run.config}`));
        for (const run of (RUNS as Array<{ folder: string, config?: string }>).filter(run => run.config === undefined)) {
            expect(JSON.parse(fs.readFileSync(path.join(root, run.folder, 'package.json'), 'utf8')).scripts.test).toBe('vitest run');
        }
    });

    test('the lint takes the changed files that exist and that it reads', () => {
        const repo = repository([...SHOP, 'tools/test-change.mjs', 'website/astro.config.mjs', 'migql/src/generated/ast.ts']);

        expect(lintable(['core/src/schema/canonical.ts', 'tools/test-change.mjs', 'core/src/gone.ts', 'CLAUDE.md', 'website/astro.config.mjs', 'migql/src/generated/ast.ts',
            'clients/java/src/main/java/org/openbrod/migace/Main.java'], repo)).toEqual(['core/src/schema/canonical.ts', 'tools/test-change.mjs']);
    });
});

// M7.20-AC-01
describe('The changed files', () => {
    test('are those that git reports for the working tree: staged, not staged and new, a renamed file under its new name', () => {
        const asked: string[][] = [];
        const git = (...args: string[]) => {
            asked.push(args);
            return ' M core/src/index.ts\0A  tools/test-change.mjs\0?? tools/test-change/test-change.test.ts\0R  cli/src/new.ts\0cli/src/old.ts\0 D cli/src/gone.ts\0';
        };

        expect(changedFiles(undefined, git)).toEqual(['cli/src/gone.ts', 'cli/src/new.ts', 'core/src/index.ts', 'tools/test-change.mjs', 'tools/test-change/test-change.test.ts']);
        expect(asked).toEqual([['status', '--porcelain', '-z', '--untracked-files=all']]);
    });

    test('with a revision they are the difference to it, with the new files of the working tree', () => {
        const asked: string[][] = [];
        const git = (...args: string[]) => {
            asked.push(args);
            return args[0] === 'diff' ? 'core/src/index.ts\0cli/src/main.ts\0' : '?? tools/new.mjs\0 M core/src/index.ts\0';
        };

        expect(changedFiles('origin/candidate', git)).toEqual(['cli/src/main.ts', 'core/src/index.ts', 'tools/new.mjs']);
        expect(asked).toEqual([['diff', '--name-only', '-z', 'origin/candidate'], ['status', '--porcelain', '-z', '--untracked-files=all']]);
    });

    test('with two revisions they are the difference between the two, and the working tree is not asked', () => {
        const asked: string[][] = [];
        const git = (...args: string[]) => (asked.push(args), 'cli/src/main.ts\0');

        expect(changedFiles('abc123..def456', git)).toEqual(['cli/src/main.ts']);
        expect(asked).toEqual([['diff', '--name-only', '-z', 'abc123', 'def456']]);
    });
});

// M7.20-AC-01
describe('What the script prints', () => {
    const found = {
        runs: [], commands: [], slow: ['cli/test/make/round-trip.slow.test.ts'],
        left: [{ what: 'the bookshop', files: ['examples/bookshop/migace.yaml', 'examples/bookshop/snippets/a.migql.yaml'] }],
        unplaced: ['version.txt'],
    };

    test('first what it ran with the seconds, then what it left to the workflow, then what it could not place', () => {
        expect(report(found, [{ name: 'the lint', seconds: 2.04, failed: false }, { name: 'cli', seconds: 11.5, failed: false, files: 3 }])).toEqual([
            'RAN the lint: 2 s',
            'RAN cli, 3 test files: 11.5 s',
            'The small set passed in 13.5 s.',
            '',
            'Left to the workflow:',
            '  slow test  cli/test/make/round-trip.slow.test.ts',
            '  the bookshop  2 files',
            '',
            'Not placed by any row of the table in tools/test-change/test-change.mjs:',
            '  version.txt',
        ]);
    });

    test('a run that failed is named, and the last line of the runs says so', () => {
        expect(report({ ...found, slow: [], left: [], unplaced: [] }, [{ name: 'the lint', seconds: 2, failed: false }, { name: 'migql', seconds: 4, failed: true, files: 1 }])).toEqual([
            'RAN the lint: 2 s',
            'FAILED migql, 1 test file: 4 s',
            'The small set FAILED: migql.',
        ]);
    });

    test('with nothing changed it says so', () => {
        expect(report({ runs: [], commands: [], slow: [], left: [], unplaced: [] }, [], 0)).toEqual(['Nothing is changed: no test was run.']);
    });

    test('with changes that pick no test it says that nothing was run', () => {
        expect(report({ ...found, slow: [], left: [] }, [], 1).slice(0, 2)).toEqual(['No test is picked by this change: nothing was run.', '']);
    });
});
