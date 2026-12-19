import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { afterEach, describe, expect, test } from 'vitest';
// @ts-expect-error: a module of the tools, written in JavaScript
import { MARKER, STOPPED, broken, readBreaks, runCommand, runSeries } from './series.mjs';

const folders: string[] = [];
const temporary = () => {
    const folder = fs.mkdtempSync(path.join(os.tmpdir(), 'migace-series-'));
    folders.push(folder);
    return folder;
};

afterEach(() => {
    for (const folder of folders.splice(0)) {
        fs.rmSync(folder, { recursive: true, force: true });
    }
});

function repository(files: Record<string, string>): string {
    const folder = temporary();
    for (const [name, content] of Object.entries(files)) {
        fs.mkdirSync(path.dirname(path.join(folder, name)), { recursive: true });
        fs.writeFileSync(path.join(folder, name), content);
    }
    return folder;
}

const each = (name: string, text: string, replacement: string, more: object = {}) => ({ name, file: 'src/a.ts', text, replacement, ...more });

describe('A file of breaks', () => {
    // M6.5-AC-20
    test('is a list of breaks: a name, a file, a text and its replacement, and for some a test command of their own', () => {
        const text = JSON.stringify({ command: 'npm test', breaks: [each('first', 'a', 'b'), each('second', 'c', '', { command: 'npx vitest run test/a' })] });

        expect(readBreaks(text)).toEqual({ command: 'npm test', breaks: [each('first', 'a', 'b'), each('second', 'c', '', { command: 'npx vitest run test/a' })] });
    });

    test('is refused when a break lacks a field, or has one that the tool does not know', () => {
        expect(() => readBreaks(JSON.stringify({ breaks: [{ name: 'first', file: 'src/a.ts', text: 'a' }] }))).toThrow('The break "first" has no replacement.');
        expect(() => readBreaks(JSON.stringify({ breaks: [{ file: 'src/a.ts', text: 'a', replacement: 'b' }] }))).toThrow('The break 1 has no name.');
        expect(() => readBreaks(JSON.stringify({ breaks: [each('first', 'a', 'b', { tests: 'x' })] }))).toThrow('The break "first" has the unknown field "tests".');
        expect(() => readBreaks(JSON.stringify({ breaks: [each('first', 'a', 'a')] }))).toThrow('The break "first" replaces its text by the same text.');
        expect(() => readBreaks(JSON.stringify([each('first', 'a', 'b')]))).toThrow('A file of breaks is an object with "breaks", a list.');
        expect(() => readBreaks(JSON.stringify({ breaks: [each('first', 'a', 'b'), each('first', 'c', 'd')] }))).toThrow('Two breaks have the name "first".');
    });
});

describe('A break', () => {
    test('replaces its text', () => {
        expect(broken('if (a && b) {', each('first', 'a && b', 'a'))).toBe('if (a) {');
    });

    // M6.5-AC-20
    test('is refused when its text occurs more than once or not at all', () => {
        expect(() => broken('a + a', each('first', 'a', 'b'))).toThrow('The text of the break "first" occurs 2 times in src/a.ts. It must occur once.');
        expect(() => broken('c', each('first', 'a', 'b'))).toThrow('The text of the break "first" does not occur in src/a.ts.');
    });

    test('takes its replacement as it is written, also with a dollar sign', () => {
        expect(broken('x = a;', each('first', 'a', "$&$'"))).toBe("x = $&$';");
    });
});

describe('A series of breaks', () => {
    const files = { 'src/a.ts': 'one two three', 'src/b.ts': 'four', 'node_modules/x/index.js': '' };

    // M6.5-AC-19, M6.5-AC-20
    test('applies one break at a time in a copy, and leaves the repository as it was', async () => {
        const root = repository(files);
        const seen: string[] = [];

        const results = await runSeries({
            root,
            breaks: [each('first', 'one', '1'), each('second', 'two', '2'), { name: 'third', file: 'src/b.ts', text: 'four', replacement: '4' }],
            test: (copy: string) => {
                expect(copy).not.toBe(root);
                seen.push(`${fs.readFileSync(path.join(copy, 'src/a.ts'), 'utf8')} ${fs.readFileSync(path.join(copy, 'src/b.ts'), 'utf8')}`);
                return seen.length === 2 ? 0 : 1;
            },
        });

        expect(seen).toEqual(['1 two three four', 'one 2 three four', 'one two three 4']);
        expect(results).toEqual([{ name: 'first', noticed: true }, { name: 'second', noticed: false }, { name: 'third', noticed: true }]);
        expect(fs.readFileSync(path.join(root, 'src/a.ts'), 'utf8')).toBe('one two three');
        expect(fs.readdirSync(root).sort()).toEqual(['node_modules', 'src']);
    });

    test('removes its copy at the end, also when a test throws', async () => {
        const root = repository(files);
        let copy = '';

        await expect(runSeries({
            root,
            breaks: [each('first', 'one', '1')],
            test: (folder: string) => {
                copy = folder;
                throw new Error('no test runner');
            },
        })).rejects.toThrow('no test runner');

        expect(fs.existsSync(copy)).toBe(false);
    });

    // M6.5-AC-20
    test('checks every break before it starts: a text that is not found once stops the series before any test runs', async () => {
        const root = repository(files);
        let runs = 0;

        await expect(runSeries({ root, breaks: [each('first', 'one', '1'), each('second', 'five', '5')], test: () => runs++ }))
            .rejects.toThrow('The text of the break "second" does not occur in src/a.ts.');
        await expect(runSeries({ root, breaks: [{ name: 'first', file: 'src/c.ts', text: 'one', replacement: '1' }], test: () => runs++ }))
            .rejects.toThrow('The file src/c.ts of the break "first" does not exist.');

        expect(runs).toBe(0);
    });

    // M6.5-AC-22
    test('writes the marker of a running series into its copy, never into the repository', async () => {
        const root = repository(files);
        let inCopy = false;

        await runSeries({
            root,
            breaks: [each('first', 'one', '1')],
            test: (copy: string) => {
                inCopy = fs.existsSync(path.join(copy, MARKER));
                expect(fs.existsSync(path.join(root, MARKER))).toBe(false);
                return 1;
            },
        });

        expect(inCopy).toBe(true);
    });

    test('runs the tests without a break first: tests that fail on whole code, or a command that finds no test, prove nothing', async () => {
        const root = repository(files);
        const seen: string[] = [];
        const test = (copy: string, each?: { name: string }) => {
            seen.push(`${each?.name ?? 'whole'}: ${fs.readFileSync(path.join(copy, 'src/a.ts'), 'utf8')}`);
            return each === undefined ? 0 : 1;
        };

        await runSeries({ root, breaks: [each('first', 'one', '1')], test, whole: [undefined] });
        expect(seen).toEqual(['whole: one two three', 'first: 1 two three']);

        await expect(runSeries({ root, breaks: [each('first', 'one', '1')], test: () => 1, whole: [{ command: 'npx vitest run nothing' }] }))
            .rejects.toThrow('The tests fail without any break: npx vitest run nothing');
    });

    test('tells each result as it comes', async () => {
        const told: string[] = [];

        await runSeries({ root: repository(files), breaks: [each('first', 'one', '1'), each('second', 'two', '2')], test: () => told.length - 1, tell: (line: string) => told.push(line) });

        expect(told.slice(1)).toEqual(['NOT NOTICED  first', 'NOTICED      second']);
        expect(told[0]).toMatch(/^The series works in .+\.$/);
    });

    test('tells when the tests of a break did not end and were stopped', async () => {
        const told: string[] = [];

        await runSeries({ root: repository(files), breaks: [each('first', 'one', '1')], test: () => STOPPED, tell: (line: string) => told.push(line) });

        expect(told[1]).toBe('NOTICED      first  (the tests did not end and were stopped)');
    });

    test('runs only the breaks that are asked for by name', async () => {
        const results = await runSeries({ root: repository(files), breaks: [each('first', 'one', '1'), each('second', 'two', '2')], only: ['second'], test: () => 1 });

        expect(results).toEqual([{ name: 'second', noticed: true }]);
        await expect(runSeries({ root: repository(files), breaks: [each('first', 'one', '1')], only: ['third'], test: () => 1 })).rejects.toThrow('No break has the name "third".');
    });
});

describe('A test command of a series', () => {
    test('gives its exit code', async () => {
        const folder = temporary();

        expect(await runCommand('node -e "process.exit(0)"', folder, 60_000)).toBe(0);
        expect(await runCommand('node -e "process.exit(3)"', folder, 60_000)).toBe(3);
    });

    test('runs in the folder that it is given', async () => {
        const folder = temporary();

        await runCommand(`node -e "require('fs').writeFileSync('here', '')"`, folder, 60_000);

        expect(fs.existsSync(path.join(folder, 'here'))).toBe(true);
    });

    // A break can turn a loop into an endless one. No test ends then, so the series ends the command.
    test('is stopped with all its children when it does not end in its time, and has failed then', async () => {
        const folder = temporary();
        fs.writeFileSync(path.join(folder, 'child.cjs'), `require('fs').writeFileSync('child', String(process.pid)); for (;;) {}`);
        fs.writeFileSync(
            path.join(folder, 'parent.cjs'),
            `require('child_process').spawn(process.execPath, ['child.cjs'], { stdio: 'ignore' }); setInterval(() => undefined, 1000);`,
        );
        const alive = (pid: number) => {
            try {
                process.kill(pid, 0);
                return true;
            } catch {
                return false;
            }
        };

        const started = Date.now();
        const code = await runCommand('node parent.cjs', folder, 2_000);

        expect(code).toBe(STOPPED);
        expect(code).not.toBe(0);
        expect(Date.now() - started).toBeLessThan(30_000);
        const child = Number(fs.readFileSync(path.join(folder, 'child'), 'utf8'));
        await expect.poll(() => alive(child), { timeout: 10_000 }).toBe(false);
    });
});

describe('The pre-commit hook', () => {
    const hooks = fileURLToPath(new URL('../git-hooks', import.meta.url));
    // None of the settings of the developer's git: a computer that signs its commits would fail the commit of the test.
    const kept = Object.fromEntries(Object.entries(process.env).filter(([name]) => ['PATH', 'Path', 'SYSTEMROOT', 'SystemRoot', 'COMSPEC', 'PATHEXT'].includes(name)));
    const env = (folder: string) => ({ ...kept, HOME: folder, USERPROFILE: folder, GIT_CONFIG_NOSYSTEM: '1', GIT_CONFIG_GLOBAL: path.join(folder, 'no-gitconfig') });
    const git = (folder: string, ...args: string[]) =>
        spawnSync('git', ['-c', 'user.name=Test', '-c', 'user.email=test@example.org', '-c', `core.hooksPath=${hooks}`, ...args], { cwd: folder, encoding: 'utf8', env: env(folder) });

    // M6.5-AC-22
    test('refuses a commit while the marker of a running series is in the working copy', () => {
        const folder = repository({ 'a.txt': 'text' });
        git(folder, 'init', '-q');
        git(folder, 'add', 'a.txt');
        fs.writeFileSync(path.join(folder, MARKER), '');

        const refused = git(folder, 'commit', '-q', '-m', 'broken');

        expect(refused.status).not.toBe(0);
        expect(refused.stderr).toContain(`Commit blocked: ${MARKER} exists. A series of deliberate breaks is running in this working copy, or one ended without cleaning up.`);

        fs.rmSync(path.join(folder, MARKER));
        expect(git(folder, 'commit', '-q', '-m', 'whole').status).toBe(0);
    });

    test('is never told to commit the marker: git ignores it', () => {
        const root = fileURLToPath(new URL('../..', import.meta.url));

        expect(fs.readFileSync(path.join(root, '.gitignore'), 'utf8').split(/\r?\n/)).toContain(MARKER);
    });
});

describe('The files of breaks that are committed', () => {
    const root = fileURLToPath(new URL('../..', import.meta.url));
    const folder = path.join(root, 'tools/break-series/breaks');

    // M6.5-AC-21
    test('are read by the tool, and each text occurs once in its file', () => {
        const files = fs.readdirSync(folder).filter(name => name.endsWith('.json'));
        expect(files.length).toBeGreaterThan(1);

        for (const name of files) {
            const { command, breaks } = readBreaks(fs.readFileSync(path.join(folder, name), 'utf8'));
            for (const each of breaks) {
                expect(each.command ?? command, `${name}: ${each.name}`).toBeTypeOf('string');
                expect(() => broken(fs.readFileSync(path.join(root, each.file), 'utf8'), each), name).not.toThrow();
            }
        }
    });
});
