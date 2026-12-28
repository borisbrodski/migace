import { spawnSync } from 'node:child_process';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, test } from 'vitest';
import { makesATemporaryFolder, removeFolder, temporaryFolder } from './temporary-folder.js';

const ROOT = fileURLToPath(new URL('../..', import.meta.url));
const HELPER = 'tools/testing/temporary-folder.ts';
/** Test files and their helpers. In `tools/` a file `.mjs` that is no test is a tool, which looks after its folders itself. */
const TEST_FOLDERS = ['cli/test', 'core/test', 'migql/test', 'databases/postgresql/test', 'tests', 'tools', 'editors/vscode/test'];
const JAVA_TEST_FOLDERS = ['clients/java/src/test', 'clients/gradle/src/test'];
const LEFT_OUT = new Set(['node_modules', 'out', 'dist', 'build', 'coverage']);
/** The files that make a temporary folder themselves, each with its reason. */
const ON_THEIR_OWN: Record<string, string> = {
    'tools/testing/temporary-folder.test.ts': 'this file, which has such calls as examples',
    'tests/package/alone.mjs': 'runs with Node alone in a folder where nothing of the repository is, and removes its folder at its end',
    'editors/vscode/test/e2e/run.mjs': 'starts VS Code without Vitest, and removes its folder at its end',
};

function files(folder: string, wanted: (file: string) => boolean): string[] {
    return fs.readdirSync(path.join(ROOT, folder), { withFileTypes: true }).flatMap(entry => {
        const file = `${folder}/${entry.name}`;
        if (entry.isDirectory()) {
            return LEFT_OUT.has(entry.name) ? [] : files(file, wanted);
        }
        return wanted(file) ? [file] : [];
    });
}

const ofTheTests = (file: string) => /\.(ts|mjs|mts)$/.test(file) && (!file.startsWith('tools/') || /\.ts$/.test(file));
const text = (file: string) => fs.readFileSync(path.join(ROOT, file), 'utf8');

// Question 155, answered on 28 December 2026
describe('The temporary folders of the tests', () => {
    test('a folder is new, empty, in the temporary folder of the computer, and has its real path and the given name', () => {
        const first = temporaryFolder('migace-helper-');
        const second = temporaryFolder('migace-helper-');

        expect(first).not.toBe(second);
        expect(fs.readdirSync(first)).toEqual([]);
        expect(path.dirname(first)).toBe(fs.realpathSync(os.tmpdir()));
        expect(path.basename(first)).toMatch(/^migace-helper-.{6}$/);
        expect(fs.realpathSync(first)).toBe(first);
    });

    test('the folders of a test file are removed when its tests have ended, after its own hooks, with what is read-only in them', () => {
        const report = path.join(temporaryFolder('migace-helper-'), 'report.txt');
        const run = spawnSync(process.execPath, [path.join(ROOT, 'node_modules/vitest/vitest.mjs'), 'run', '--config', path.join(ROOT, 'tools/testing/example/vitest.config.ts')],
            { cwd: ROOT, encoding: 'utf8', env: { ...process.env, MIGACE_EXAMPLE_REPORT: report } });

        expect(run.status, run.stdout + run.stderr).toBe(0);
        const made = fs.readFileSync(report, 'utf8').trim().split('\n');
        expect(made.map(folder => path.basename(folder).slice(0, -6))).toEqual(['migace-example-read-', 'migace-example-before-', 'migace-example-test-']);
        expect(made.map(folder => fs.existsSync(folder))).toEqual([false, false, false]);
    });

    test('a folder that is gone already, or that cannot be removed, fails nothing', () => {
        const folder = temporaryFolder('migace-helper-');
        fs.rmSync(folder, { recursive: true });

        expect(() => removeFolder(folder)).not.toThrow();
        expect(() => removeFolder(path.join(folder, 'never', 'there'))).not.toThrow();
    });

    test('no test makes a temporary folder another way', () => {
        const making = TEST_FOLDERS.flatMap(folder => files(folder, ofTheTests)).filter(file => file !== HELPER && !(file in ON_THEIR_OWN) && makesATemporaryFolder(text(file)));
        const inJava = JAVA_TEST_FOLDERS.flatMap(folder => files(folder, file => /\.(java|kt)$/.test(file))).filter(file => makesATemporaryFolder(text(file)));

        expect(making).toEqual([]);
        // A test of the Java runner or of the Gradle plugin takes a folder of JUnit: @TempDir.
        expect(inJava).toEqual([]);
        expect(makesATemporaryFolder(text(HELPER))).toBe(true);
    });

    test('every file that is on its own is there and makes a folder', () => {
        expect(Object.keys(ON_THEIR_OWN).filter(file => !fs.existsSync(path.join(ROOT, file)) || !makesATemporaryFolder(text(file)))).toEqual([]);
    });

    test.each([
        ["fs.mkdtempSync(path.join(os.tmpdir(), 'migace-x-'))", true],
        ['await fs.promises.mkdtemp(prefix)', true],
        ["mkdirSync(path.join(tmpdir(), 'fixed-name'))", true],
        ['Files.createTempDirectory("migace-check")', true],
        ['File.createTempFile("a", "b")', true],
        ['kotlin.io.path.createTempDirectory()', true],
        ["const folder = temporaryFolder('migace-x-')", false],
        ['@TempDir Path folder;', false],
        ["const noGit = { PATH: path.join(os.tmpdir(), 'migace-no-such-folder') }", false],
        ['expect(fs.readdirSync(env.TMPDIR)).toEqual([])', false],
    ])('a temporary folder made by hand is found in %s: %s', (code, found) => {
        expect(makesATemporaryFolder(code)).toBe(found);
    });
});
