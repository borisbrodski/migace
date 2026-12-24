import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, describe, expect, test } from 'vitest';
// @ts-expect-error: a module of the tools, written in JavaScript
import { BREAKS, copyRepository, summary } from './break-series.mjs';

const root = fileURLToPath(new URL('../..', import.meta.url));
const folders: string[] = [];
const temporary = () => {
    const folder = fs.mkdtempSync(path.join(os.tmpdir(), 'migace-break-'));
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
        expect(fs.lstatSync(path.join(copy, 'node_modules')).isSymbolicLink()).toBe(true);
        expect(fs.lstatSync(path.join(copy, 'migql/node_modules')).isSymbolicLink()).toBe(true);
        expect(fs.existsSync(path.join(copy, 'node_modules/vitest'))).toBe(true);
        expect(fs.existsSync(path.join(copy, '.git'))).toBe(false);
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
