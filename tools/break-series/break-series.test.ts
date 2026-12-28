import * as fs from 'node:fs';
import * as path from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, describe, expect, test } from 'vitest';
// @ts-expect-error: a module of the tools, written in JavaScript
import { BREAKS, copyRepository, summary } from './break-series.mjs';
import { temporaryFolder } from '../testing/temporary-folder.js';

const root = fileURLToPath(new URL('../..', import.meta.url));
const folders: string[] = [];
const temporary = () => {
    const folder = temporaryFolder('migace-break-');
    folders.push(folder);
    return folder;
};

afterEach(() => {
    for (const folder of folders.splice(0)) {
        fs.rmSync(folder, { recursive: true, force: true });
    }
});

/** A small repository: a source file, a folder of tests, an ignored folder of packages and a git folder. */
function repository(): string {
    const folder = temporary();
    fs.mkdirSync(path.join(folder, 'databases/postgresql/src'), { recursive: true });
    fs.writeFileSync(path.join(folder, 'databases/postgresql/src/script.ts'), 'the script');
    fs.mkdirSync(path.join(folder, 'migql/test'), { recursive: true });
    fs.writeFileSync(path.join(folder, 'migql/test/expected.sql'), 'expected');
    fs.mkdirSync(path.join(folder, 'migql/node_modules/some-package'), { recursive: true });
    fs.mkdirSync(path.join(folder, 'node_modules/vitest'), { recursive: true });
    fs.writeFileSync(path.join(folder, 'node_modules/vitest/package.json'), '{}');
    fs.mkdirSync(path.join(folder, '.git'), { recursive: true });
    fs.writeFileSync(path.join(folder, '.git/HEAD'), 'ref');
    return folder;
}

describe('The break series', () => {
    // M4.8-AC-05
    test('works in a copy: a change in the copy leaves the working tree as it was', () => {
        const original = repository();
        const copy = path.join(temporary(), 'copy');

        copyRepository(original, copy);
        fs.writeFileSync(path.join(copy, 'databases/postgresql/src/script.ts'), 'a break');
        fs.writeFileSync(path.join(copy, 'migql/test/expected.sql'), 'rewritten');

        expect(fs.readFileSync(path.join(original, 'databases/postgresql/src/script.ts'), 'utf8')).toBe('the script');
        expect(fs.readFileSync(path.join(original, 'migql/test/expected.sql'), 'utf8')).toBe('expected');
    });

    // M4.8-AC-05
    test('copies the files with changes that are not committed, links the installed packages, and leaves out git', () => {
        const original = repository();
        const copy = path.join(temporary(), 'copy');

        copyRepository(original, copy);

        expect(fs.readFileSync(path.join(copy, 'databases/postgresql/src/script.ts'), 'utf8')).toBe('the script');
        expect(fs.lstatSync(path.join(copy, 'node_modules/vitest')).isSymbolicLink()).toBe(true);
        expect(fs.lstatSync(path.join(copy, 'migql/node_modules/some-package')).isSymbolicLink()).toBe(true);
        expect(fs.readFileSync(path.join(copy, 'node_modules/vitest/package.json'), 'utf8')).toBe('{}');
        expect(fs.existsSync(path.join(copy, '.git'))).toBe(false);
    });

    // Found on 24 December 2026: with the whole folder of packages linked, a built `mig` of the copy loaded the packages
    // of the repository, and a break in one of them was invisible to the tests of another package.
    test('a package that is a folder of the repository itself is, in the copy, the folder of the copy', () => {
        const original = repository();
        fs.mkdirSync(path.join(original, 'core/out'), { recursive: true });
        fs.writeFileSync(path.join(original, 'core/out/index.js'), 'the code');
        fs.mkdirSync(path.join(original, 'node_modules/@openbrod'));
        fs.symlinkSync(path.join(original, 'core'), path.join(original, 'node_modules/@openbrod/migace-core'), 'junction');
        fs.mkdirSync(path.join(original, 'node_modules/@types/node'), { recursive: true });
        fs.writeFileSync(path.join(original, 'node_modules/.package-lock.json'), 'the lock');
        const elsewhere = temporary();
        fs.symlinkSync(elsewhere, path.join(original, 'node_modules/linked-by-hand'), 'junction');
        const copy = path.join(temporary(), 'copy');

        copyRepository(original, copy);
        fs.writeFileSync(path.join(copy, 'core/out/index.js'), 'a break');

        expect(fs.realpathSync(path.join(copy, 'node_modules/linked-by-hand'))).toBe(fs.realpathSync(elsewhere));

        expect(fs.readFileSync(path.join(copy, 'node_modules/@openbrod/migace-core/out/index.js'), 'utf8')).toBe('a break');
        expect(fs.readFileSync(path.join(original, 'node_modules/@openbrod/migace-core/out/index.js'), 'utf8')).toBe('the code');
        expect(fs.realpathSync(path.join(copy, 'node_modules/@types/node'))).toBe(fs.realpathSync(path.join(original, 'node_modules/@types/node')));
        expect(fs.readFileSync(path.join(copy, 'node_modules/.package-lock.json'), 'utf8')).toBe('the lock');
    });

    test('the commands of the packages are those of the copy: a link among them points as it did, from its own folder', () => {
        const original = repository();
        fs.mkdirSync(path.join(original, 'cli/out'), { recursive: true });
        fs.writeFileSync(path.join(original, 'cli/out/start.js'), 'the command');
        fs.mkdirSync(path.join(original, 'node_modules/@openbrod'));
        fs.symlinkSync(path.join(original, 'cli'), path.join(original, 'node_modules/@openbrod/migace-cli'), 'junction');
        fs.mkdirSync(path.join(original, 'node_modules/.bin'));
        fs.writeFileSync(path.join(original, 'node_modules/.bin/mig.cmd'), 'node ..\\@openbrod\\migace-cli\\out\\start.js');
        const linked = process.platform !== 'win32';
        if (linked) {
            fs.symlinkSync('../@openbrod/migace-cli/out/start.js', path.join(original, 'node_modules/.bin/mig'));
        }
        const copy = path.join(temporary(), 'copy');

        copyRepository(original, copy);
        fs.writeFileSync(path.join(copy, 'cli/out/start.js'), 'a break');

        expect(fs.readFileSync(path.join(copy, 'node_modules/.bin/mig.cmd'), 'utf8')).toContain('migace-cli');
        if (linked) {
            expect(fs.readFileSync(path.join(copy, 'node_modules/.bin/mig'), 'utf8')).toBe('a break');
        }
    });

    // M8.1-AC-11: the tests of the extension download a VS Code of several hundred megabytes into their folder.
    test('links the VS Code that the tests of the extension downloaded, as it links the installed packages', () => {
        const original = repository();
        fs.mkdirSync(path.join(original, 'editors/vscode/.vscode-test/vscode-linux-x64-1.0.0'), { recursive: true });
        fs.writeFileSync(path.join(original, 'editors/vscode/.vscode-test/vscode-linux-x64-1.0.0/code'), 'the editor');
        fs.mkdirSync(path.join(original, 'editors/vscode/src'), { recursive: true });
        const copy = path.join(temporary(), 'copy');

        copyRepository(original, copy);

        expect(fs.lstatSync(path.join(copy, 'editors/vscode/.vscode-test')).isSymbolicLink()).toBe(true);
        expect(fs.readFileSync(path.join(copy, 'editors/vscode/.vscode-test/vscode-linux-x64-1.0.0/code'), 'utf8')).toBe('the editor');
        expect(fs.lstatSync(path.join(copy, 'editors/vscode/src')).isSymbolicLink()).toBe(false);
    });

    // M4.8-AC-06
    test('ends with the list of the breaks that no test noticed, and an exit code that is not zero then', () => {
        expect(summary([{ name: 'a', noticed: true }, { name: 'b', noticed: true }])).toEqual({ text: 'All 2 breaks were noticed.', code: 0 });
        expect(summary([{ name: 'a', noticed: false }, { name: 'b', noticed: true }, { name: 'c', noticed: false }])).toEqual({
            text: '2 of 3 breaks were not noticed:\n- a\n- c', code: 1,
        });
    });

    test('finds the text of every break in the script once', () => {
        const script = fs.readFileSync(path.join(root, 'databases/postgresql/src/script.ts'), 'utf8');

        const notOnce = (BREAKS as Array<[string, string, string]>).filter(([, from]) => script.split(from).length !== 2).map(([name]) => name);

        expect(notOnce).toEqual([]);
    });

    // M4.8-AC-04
    test('has a break for the join of the two pieces of a batched statement', () => {
        expect((BREAKS as Array<[string]>).map(([name]) => name)).toContain('a portion loses the text after its range');
    });
});
