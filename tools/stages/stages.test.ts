import * as fs from 'node:fs';
import * as path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, test } from 'vitest';
import cliFast from '../../cli/vitest.config.js';
import cliSlow from '../../cli/vitest.slow.config.js';
import coreFast from '../../core/vitest.config.js';
import postgresqlFast from '../../databases/postgresql/vitest.config.js';
import migqlFast from '../../migql/vitest.config.js';
import acceptanceFast from '../../tests/acceptance/vitest.config.js';
import acceptanceSlow from '../../tests/acceptance/vitest.slow.config.js';
import coverage from '../../vitest.coverage.config.js';
// @ts-expect-error: a module of the tools, written in JavaScript
import { matches, stageOf, testFiles } from './stages.mjs';

const root = fileURLToPath(new URL('../..', import.meta.url));
const PACKAGES: Record<string, { fast: Config, slow?: Config }> = {
    'core': { fast: coreFast },
    'migql': { fast: migqlFast },
    'databases/postgresql': { fast: postgresqlFast },
    'cli': { fast: cliFast, slow: cliSlow },
};
interface Config { test?: { include?: string[], exclude?: string[] } }

const runs = (config: Config | undefined, file: string) => config !== undefined && matches(file, config.test?.include ?? [], config.test?.exclude ?? []);

describe('The stage of a test file', () => {
    test('is slow by its name, server or llm by its folder, and fast otherwise', () => {
        expect(stageOf('test/make/round-trip.slow.test.ts')).toBe('slow');
        expect(stageOf('test/make/order.test.ts')).toBe('fast');
        expect(stageOf('test/server/bookshop-on-server.test.ts')).toBe('server');
        expect(stageOf('test/llm-real/rows.test.ts')).toBe('llm');
    });

    test('is matched against the patterns of a configuration', () => {
        expect(matches('test/make/order.test.ts', ['test/**/*.test.ts'], ['test/**/*.slow.test.ts'])).toBe(true);
        expect(matches('test/make/round-trip.slow.test.ts', ['test/**/*.test.ts'], ['test/**/*.slow.test.ts'])).toBe(false);
        expect(matches('test/order.test.ts', ['test/**/*.test.ts'], [])).toBe(true);
        expect(matches('src/order.ts', ['test/**/*.test.ts'], [])).toBe(false);
    });
});

describe('The two stages of the tests', () => {
    const files = Object.keys(PACKAGES).flatMap(name => (testFiles(path.join(root, name)) as string[]).map(file => ({ name, file })));
    const inStages = files.filter(({ file }) => ['fast', 'slow'].includes(stageOf(file)));

    // M6.5-AC-14
    test('have every test file in exactly one of them: npm test runs the fast ones, npm run test:slow the others', () => {
        const wrong = inStages.filter(({ name, file }) => {
            const { fast, slow } = PACKAGES[name];
            return runs(fast, file) !== (stageOf(file) === 'fast') || runs(slow, file) !== (stageOf(file) === 'slow');
        });

        expect(wrong).toEqual([]);
        expect(inStages.length).toBeGreaterThan(90);
    });

    // M6.5-AC-14
    test('lose no test: the files that were slow on 18 December are all there, and the round trips among them', () => {
        const slow = inStages.filter(({ file }) => stageOf(file) === 'slow').map(({ name, file }) => `${name}/${file}`).sort();

        // Later slow files may join them, such as the tests that build a git repository (M7.2-AC-24).
        expect(slow).toEqual(expect.arrayContaining([
            'cli/test/llm-baseline.slow.test.ts', 'cli/test/make-bookshop.slow.test.ts', 'cli/test/make-llm.slow.test.ts',
            'cli/test/make/round-trip.slow.test.ts', 'cli/test/testdata-examples.slow.test.ts',
        ]));
        expect(slow).toEqual(expect.arrayContaining(['cli/test/revision.slow.test.ts', 'cli/test/revisions.slow.test.ts']));
        const cases = fs.readFileSync(path.join(root, 'cli/test/make/round-trip.slow.test.ts'), 'utf8');
        expect(cases.match(/^ {4}'[^\n]+': \{/gm)?.length).toBeGreaterThanOrEqual(47);
    });

    test('leave the tests on a real server and on a real language model to their own commands', () => {
        const others = files.filter(({ name, file }) => ['server', 'llm'].includes(stageOf(file)) && (runs(PACKAGES[name].fast, file) || runs(PACKAGES[name].slow, file)));

        expect(others).toEqual([]);
    });

    // M6.5-AC-15
    test('run together in the coverage run, each test once', () => {
        const missing = inStages.filter(({ name, file }) => !runs(coverage, `${name}/${file}`));
        const tooMany = files.filter(({ name, file }) => !['fast', 'slow'].includes(stageOf(file)) && runs(coverage, `${name}/${file}`));

        expect(missing).toEqual([]);
        expect(tooMany).toEqual([]);
    });

    // M6.5-AC-12, M6.5-AC-15
    test('have their commands: test, test:slow and test:all; the workflow runs the coverage run in place of npm test', () => {
        const { scripts } = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8')) as { scripts: Record<string, string> };
        expect(scripts['test:slow']).toBe('npm run test:slow --workspaces --if-present && npm run test:acceptance:slow && npm run test:mistakes:slow');
        expect(scripts['test:all']).toBe('npm test && npm run test:slow');

        const workflow = fs.readFileSync(path.join(root, '.github/workflows/build.yml'), 'utf8');
        // M9.1-AC-03: the tests of the npm package need the network, so they are a step of the workflow and no part of npm test.
        for (const step of ['test:coverage', 'test:tools', 'test:editor', 'test:acceptance', 'test:acceptance:slow', 'test:mistakes:slow', 'test:package']) {
            expect(workflow).toMatch(new RegExp(`run: node tools/counted\\.mjs \\S+ npm run ${step}\n`));
        }
        expect(scripts.test).toBe('npm run test --workspaces --if-present && npm run test:tools && npm run test:editor && npm run test:acceptance');
        expect(workflow).not.toMatch(/run: npm test\s/);
        expect(workflow).not.toMatch(/run: npm run test:(slow|all)\s/);
    });

    // M7.16-AC-08: the scenarios with the built command have two stages too, and the same rule for the name of a slow one.
    test('have every scenario with the built command in exactly one of them', () => {
        const scenarios = (fs.readdirSync(path.join(root, 'tests/acceptance')) as string[]).filter(name => name.endsWith('.test.ts'));
        const wrong = scenarios.filter(file => runs(acceptanceFast, file) !== (stageOf(file) === 'fast') || runs(acceptanceSlow, file) !== (stageOf(file) === 'slow'));

        expect(wrong).toEqual([]);
        expect(scenarios.filter(file => stageOf(file) === 'slow')).toEqual(['moving-columns.slow.test.ts', 'switching.slow.test.ts']);
        const { scripts } = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8')) as { scripts: Record<string, string> };
        expect(scripts['test:acceptance:slow']).toBe('vitest run --config tests/acceptance/vitest.slow.config.ts');
        expect(scripts['test:mistakes:slow']).toBe('vitest run --config tests/mistakes/vitest.slow.config.ts');
    });

    // M7.16-AC-08: the tests that run a whole command many times, or take seconds each, left the fast stage on 24 December.
    test('keep the heavy tests of the commands in the slow stage, where they went, and lose none of them', () => {
        const slow = inStages.filter(({ file }) => stageOf(file) === 'slow').map(({ name, file }) => `${name}/${file}`);

        expect(slow).toEqual(expect.arrayContaining(['ha-proof', 'test-command', 'archive-command', 'released', 'make-command', 'baseline-command', 'ls-names-server', 'ls-names', 'ls-names-ha']
            .map(name => `cli/test/${name}.slow.test.ts`)));
    });

    // M9.1-AC-09, M9.1-AC-04
    test('the workflow tries a publish of the npm package without publishing, and uses the package with the files of the repository removed', () => {
        const workflow = fs.readFileSync(path.join(root, '.github/workflows/build.yml'), 'utf8');

        expect(workflow).toContain('        working-directory: dist/package\n        run: npm publish --dry-run\n');
        expect(workflow.match(/npm publish(?! --dry-run)/g)).toBeNull();
        const alone = workflow.slice(workflow.indexOf('  package-alone:'), workflow.indexOf('  oldest-postgresql:'));
        expect(alone).toContain('find "$GITHUB_WORKSPACE" -mindepth 1 -maxdepth 1 ! -name .git -exec rm -rf {} +');
        expect(alone.indexOf('rm -rf')).toBeLessThan(alone.indexOf('node alone.mjs migace-*.tgz'));
    });
});
