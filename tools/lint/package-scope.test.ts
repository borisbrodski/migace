import * as fs from 'node:fs';
import * as path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, test } from 'vitest';

const ROOT = fileURLToPath(new URL('../..', import.meta.url));
/** What a build or a tool writes, and what is no part of the repository. */
const LEFT_OUT = new Set(['node_modules', '.git', 'out', 'dist', 'build', 'coverage', 'reports', '.gradle', '.astro', '.stryker-tmp', '.vscode-test']);
/** Files that are no text. */
const NO_TEXT = /\.(png|jpe?g|gif|ico|webp|woff2?|ttf|jar|zip|tgz|gz|pdf|wasm)$/i;

/** The scope that the packages of the workspace had. The owner does not hold it on npm: a stranger could publish under it. */
const OLD_SCOPE = ['@', 'migace', '/'].join('');
const NAMES_A_PACKAGE = new RegExp(`${OLD_SCOPE}[a-z]`);

function files(folder: string): string[] {
    return fs.readdirSync(path.join(ROOT, folder), { withFileTypes: true }).flatMap(entry => {
        const file = folder === '' ? entry.name : `${folder}/${entry.name}`;
        if (entry.isDirectory()) {
            return LEFT_OUT.has(entry.name) ? [] : files(file);
        }
        return entry.isFile() && !NO_TEXT.test(entry.name) ? [file] : [];
    });
}

// M9.1-AC-11
describe('The packages of the workspace', () => {
    test('have the scope @openbrod and the names of the decision', () => {
        const names = ['core', 'migql', 'databases/postgresql', 'cli'].map(folder => (JSON.parse(fs.readFileSync(path.join(ROOT, folder, 'package.json'), 'utf8')) as { name: string }).name);

        expect(names).toEqual(['@openbrod/migace-core', '@openbrod/migace-migql', '@openbrod/migace-postgresql', '@openbrod/migace-cli']);
    });

    test('are named with the old scope in no file of the repository, the vault and the website included', () => {
        const all = files('');
        const naming = all.filter(file => NAMES_A_PACKAGE.test(fs.readFileSync(path.join(ROOT, file), 'utf8')));

        expect(naming).toEqual([]);
        // The search does look at the vault, the website and the lock of the dependencies.
        expect(all).toEqual(expect.arrayContaining(['MIG-Ace-vault/home.md', 'website/package.json', 'package-lock.json', 'cli/src/main.ts']));
        // It reads every file of the repository: a slow computer of the workflow needs more than the five seconds of a test.
    }, 120_000);

    test('the search finds a name with the old scope, and not the scope alone', () => {
        expect(NAMES_A_PACKAGE.test(`import { fingerprint } from '${OLD_SCOPE}core';`)).toBe(true);
        expect(NAMES_A_PACKAGE.test(`renamed from \`${OLD_SCOPE}…\` to another scope`)).toBe(false);
        expect(NAMES_A_PACKAGE.test('-- @migace statement')).toBe(false);
    });
});
