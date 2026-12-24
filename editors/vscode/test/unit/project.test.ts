import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { afterEach, describe, expect, test } from 'vitest';
import { foldersOf, kindOf, projectOf, serverOf, statusOf } from '../../src/project.js';

const folders: string[] = [];
afterEach(() => {
    for (const folder of folders.splice(0)) {
        fs.rmSync(folder, { recursive: true, force: true });
    }
});

/** A folder with the given files, by their path relative to it. */
function folderWith(files: Record<string, string>): string {
    const folder = fs.mkdtempSync(path.join(fs.realpathSync(os.tmpdir()), 'migace-editor-'));
    folders.push(folder);
    for (const [file, content] of Object.entries(files)) {
        fs.mkdirSync(path.dirname(path.join(folder, file)), { recursive: true });
        fs.writeFileSync(path.join(folder, file), content);
    }
    return folder;
}

// M8.1-AC-05
describe('The project of a file', () => {
    test('is the nearest folder at or above the file that has a migace.yaml', () => {
        const root = folderWith({ 'shop/migace.yaml': '', 'shop/migrations/a.migql.yaml': '', 'shop/tools/inner/migace.yaml': '', 'shop/tools/inner/schema/x.sql': '' });

        expect(projectOf(path.join(root, 'shop/migrations/a.migql.yaml'))).toBe(path.join(root, 'shop'));
        expect(projectOf(path.join(root, 'shop/migace.yaml'))).toBe(path.join(root, 'shop'));
        expect(projectOf(path.join(root, 'shop/tools/inner/schema/x.sql'))).toBe(path.join(root, 'shop/tools/inner'));
    });

    test('a file in no project has none', () => {
        const root = folderWith({ 'notes/values.yaml': '' });

        expect(projectOf(path.join(root, 'notes/values.yaml'))).toBeUndefined();
    });
});

// M8.1-AC-05, M8.1-AC-10
describe('What a file is for MIG-Ace', () => {
    const project = path.join(path.sep, 'work', 'shop');
    const at = (file: string) => path.join(project, ...file.split('/'));
    const DEFAULTS = foldersOf('');

    test('a snippet in the folder of the snippets is an active snippet; one in the archive or in another folder of releases is not', () => {
        expect(kindOf(at('migrations/20260302-0900-a.migql.yaml'), project, DEFAULTS)).toBe('snippet');
        expect(kindOf(at('migrations/2026/20260302-0900-a.migql.yaml'), project, DEFAULTS)).toBe('snippet');
        expect(kindOf(at('archive/2026/20260302-0900-a.migql.yaml'), project, DEFAULTS)).toBe('archived');
        expect(kindOf(at('releases/20260302-0900-a.migql.yaml'), project, DEFAULTS)).toBe('archived');
    });

    test('the files of the project by their names: the project file, the local file, a release file', () => {
        expect(kindOf(at('migace.yaml'), project, DEFAULTS)).toBe('project');
        expect(kindOf(at('migace.local.yaml'), project, DEFAULTS)).toBe('local');
        expect(kindOf(at('releases/1.2.0.yaml'), project, DEFAULTS)).toBe('release');
        // Only the project file of the project folder is one.
        expect(kindOf(at('schema/migace.yaml'), project, DEFAULTS)).toBeUndefined();
    });

    test('follows the folders that the project file names', () => {
        const named = foldersOf('# the bookshop\nmigrations: db/changes/\nreleases: "db/released"\narchive: \'db/old\'\nha:\n  releases: 7\n');

        expect(named).toEqual({ migrations: 'db/changes', releases: 'db/released', archive: 'db/old' });
        expect(kindOf(at('db/changes/20260302-0900-a.migql.yaml'), project, named)).toBe('snippet');
        expect(kindOf(at('db/released/1.2.0.yaml'), project, named)).toBe('release');
        expect(kindOf(at('db/old/20260302-0900-a.migql.yaml'), project, named)).toBe('archived');
        expect(kindOf(at('releases/1.2.0.yaml'), project, named)).toBeUndefined();
    });

    test('any other file is nothing, also a YAML file; a snippet outside every project is still a snippet', () => {
        expect(kindOf(at('schema/10-tables.sql'), project, DEFAULTS)).toBeUndefined();
        expect(kindOf(at('deploy/values.yaml'), project, DEFAULTS)).toBeUndefined();
        expect(kindOf(at('releases/notes.txt'), project, DEFAULTS)).toBeUndefined();
        expect(kindOf(path.join(path.sep, 'tmp', 'try.migql.yaml'), undefined, DEFAULTS)).toBe('snippet');
        expect(kindOf(path.join(path.sep, 'tmp', 'migace.yaml'), undefined, DEFAULTS)).toBeUndefined();
    });
});

// M8.1, choice 2
describe('The language server to start', () => {
    const bundled = () => folderWith({ 'node_modules/migace/package.json': '{ "name": "migace", "version": "0.4.0" }', 'node_modules/migace/bin/mig.mjs': '' });
    const mig = (folder: string) => path.join(folder, 'node_modules', 'migace', 'bin', 'mig.mjs');

    test('is the one of the package that the project has installed, in its folder or above it', () => {
        const root = folderWith({
            'node_modules/migace/package.json': '{ "name": "migace", "version": "0.3.1" }', 'node_modules/migace/bin/mig.mjs': '',
            'src/main/migace/migace.yaml': '',
        });

        expect(serverOf(path.join(root, 'src/main/migace'), bundled())).toEqual({ source: 'project', version: '0.3.1', module: mig(root) });
        expect(serverOf(root, bundled())).toEqual({ source: 'project', version: '0.3.1', module: mig(root) });
    });

    test('is the one that the extension brings when the project has none, or has no project', () => {
        const extension = bundled();
        const root = folderWith({ 'shop/migace.yaml': '' });

        expect(serverOf(path.join(root, 'shop'), extension)).toEqual({ source: 'bundled', version: '0.4.0', module: mig(extension) });
        expect(serverOf(undefined, extension)).toEqual({ source: 'bundled', version: '0.4.0', module: mig(extension) });
    });

    test('a folder node_modules/migace that is no package of MIG-Ace is passed over', () => {
        const extension = bundled();
        const root = folderWith({ 'node_modules/migace/package.json': '{ "name": "something-else", "version": "9.0.0" }', 'node_modules/migace/bin/mig.mjs': '', 'migace.yaml': '' });
        const broken = folderWith({ 'node_modules/migace/package.json': 'not JSON', 'migace.yaml': '' });

        expect(serverOf(root, extension).source).toBe('bundled');
        expect(serverOf(broken, extension).source).toBe('bundled');
    });

    test('the status bar says which one runs', () => {
        expect(statusOf({ source: 'project', version: '0.3.1', module: 'x' })).toEqual({ text: 'MIG-Ace 0.3.1', tooltip: 'The language server of MIG-Ace 0.3.1, which this project has installed.' });
        expect(statusOf({ source: 'bundled', version: '0.4.0', module: 'x' })).toEqual({
            text: 'MIG-Ace 0.4.0 (bundled)',
            tooltip: 'The language server of MIG-Ace 0.4.0, which the extension brings. A project that installs the npm package migace gets the server of its own version.',
        });
    });
});
