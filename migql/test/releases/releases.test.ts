import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { afterEach, describe, expect, test } from 'vitest';
import { readReleases } from '../../src/releases/releases.js';
import { lines } from '../support.js';

const folders: string[] = [];

function folderWith(files: Record<string, string>): string {
    const folder = fs.mkdtempSync(path.join(os.tmpdir(), 'migql-releases-'));
    folders.push(folder);
    for (const [file, text] of Object.entries(files)) {
        fs.mkdirSync(path.dirname(path.join(folder, file)), { recursive: true });
        fs.writeFileSync(path.join(folder, file), text);
    }
    return folder;
}

afterEach(() => {
    for (const folder of folders.splice(0)) {
        fs.rmSync(folder, { recursive: true, force: true });
    }
});

const release = (name: string, basedOn: string[], ...snippets: string[]) =>
    lines(`release: ${name}`, 'date: 2026-03-20', `based-on: [${basedOn.join(', ')}]`, ...(snippets.length > 0 ? ['snippets:', ...snippets.map(each => `  ${each}`)] : ['snippets: {}']));

const shown = (problems: Array<{ file: string, line: number, column: number, message: string }>) => problems.map(each => `${each.file}:${each.line}:${each.column}: ${each.message}`);

describe('The release files of a folder', () => {
    test('are its files that end in .yaml, in the order of their characters', () => {
        const releases = readReleases(folderWith({
            '1.1.0.yaml': release('1.1.0', ['1.0.0']),
            '1.0.0.yaml': release('1.0.0', [], 'A: { name: 20260302-0900-a, parts: { p: v1:9f3e21ab77c0 } }'),
            'README.md': 'no release',
            'older/0.9.yaml': release('0.9', []),
        }));

        expect(releases.problems).toEqual([]);
        expect(releases.files.map(each => each.name)).toEqual(['1.0.0.yaml', '1.1.0.yaml']);
        expect(releases.set.heads()).toEqual(['1.1.0']);
        expect(releases.set.uids()).toEqual(['A']);
        expect(releases.files[0].places.uids.get('A')).toEqual({ line: 5, column: 3 });
    });

    // M7.1-AC-14: a project without a release has no folder of releases
    test('are none when the folder does not exist', () => {
        const releases = readReleases(path.join(folderWith({}), 'releases'));

        expect(releases.files).toEqual([]);
        expect(releases.problems).toEqual([]);
        expect(releases.set.uids()).toEqual([]);
    });

    // M7.1 choice 3
    test('may have any version as their name', () => {
        const releases = readReleases(folderWith({
            '2024-Q3.yaml': release('2024-Q3', []),
            'Frühjahr.yaml': release('Frühjahr', ['2024-Q3']),
            '1.10.yaml': release('"1.10"', ['Frühjahr']),
        }));

        expect(releases.problems).toEqual([]);
        expect(releases.set.heads()).toEqual(['1.10']);
    });

    // M7.1-AC-15
    test('have an error with its place when a file cannot be read', () => {
        const releases = readReleases(folderWith({ '1.0.0.yaml': lines('release: 1.0.0', 'date: soon', 'based-on: []', 'snippets: {}'), '1.1.0.yaml': release('1.1.0', []) }));

        expect(shown(releases.problems)).toEqual(['1.0.0.yaml:2:7: The date is written as 2026-03-20.']);
        expect(releases.files.map(each => each.name)).toEqual(['1.1.0.yaml']);
    });

    // M7.1-AC-15
    test('have an error with its place when "release" is not the name of the file', () => {
        const releases = readReleases(folderWith({ '1.0.0.yaml': release('1.0.1', []) }));

        expect(shown(releases.problems)).toEqual(['1.0.0.yaml:1:10: The file 1.0.0.yaml is the release 1.0.0, and "release" says 1.0.1. A release file is written by "mig release" and not renamed.']);
    });

    // M7.1-AC-15
    test('have an error with its place when "based-on" names a release that has no file', () => {
        const releases = readReleases(folderWith({ '1.0.0.yaml': release('1.0.0', []), '1.1.0.yaml': release('1.1.0', ['1.0.0', '0.9.0']) }));

        expect(shown(releases.problems)).toEqual(['1.1.0.yaml:3:19: The release 1.1.0 builds on the release 0.9.0, and there is no file 0.9.0.yaml.']);
    });

    test('have an error when they build on each other in a ring', () => {
        const releases = readReleases(folderWith({ '1.yaml': release('1', ['2']), '2.yaml': release('2', ['1']) }));

        expect(shown(releases.problems)).toEqual(['1.yaml:3:12: The release 1 builds on the release 2, which builds on the release 1 again.', '2.yaml:3:12: The release 2 builds on the release 1, which builds on the release 2 again.']);
    });
});
