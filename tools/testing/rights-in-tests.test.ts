import * as fs from 'node:fs';
import * as path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, test } from 'vitest';

const root = fileURLToPath(new URL('../..', import.meta.url));
const FOLDERS = ['core/test', 'migql/test', 'databases/postgresql/test', 'cli/test', 'tests', 'tools', 'editors/vscode/test'];

/** Whether a test takes the right to write from a file or a folder and does not ask who runs it. */
function takesARightFromEverybodyButRoot(text: string): boolean {
    return /chmodSync\(.*,\s*0o[0-5][0-7]{2}\)/.test(text) && !text.includes('getuid');
}

function testFiles(folder: string): string[] {
    return fs.readdirSync(path.join(root, folder), { withFileTypes: true, recursive: true })
        .filter(entry => entry.isFile() && entry.name.endsWith('.test.ts') && !entry.parentPath.includes('node_modules'))
        .map(entry => path.relative(root, path.join(entry.parentPath, entry.name)).split(path.sep).join('/'));
}

// Question 161 (e), from the review of 27 December
describe('A test that takes the right to write away', () => {
    test('is left out for a user who writes everywhere: the user root, for whom the right cannot be taken away', () => {
        expect(takesARightFromEverybodyButRoot("fs.chmodSync(path.join(folder, 'releases'), 0o555);")).toBe(true);
        expect(takesARightFromEverybodyButRoot("const everywhere = process.getuid?.() === 0;\nfs.chmodSync(folder, 0o555);")).toBe(false);
        expect(takesARightFromEverybodyButRoot("fs.chmodSync(path.join(folder, 'bin/mig'), 0o755);")).toBe(false);

        expect(FOLDERS.flatMap(testFiles).filter(file => takesARightFromEverybodyButRoot(fs.readFileSync(path.join(root, file), 'utf8')))).toEqual([]);
    });
});
