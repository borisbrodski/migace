import * as fs from 'node:fs';
import * as path from 'node:path';
import { afterEach, describe, expect, test } from 'vitest';
import { asTheFolderIsWritten, loadProject, loadSnippetTexts } from '../../src/project.js';
import { lines, partWhen } from '../support.js';
import { temporaryFolder } from '../../../tools/testing/temporary-folder.js';

const folders: string[] = [];

/** Writes the files into a new folder and returns it. */
function folderWith(files: Record<string, string>): string {
    const folder = temporaryFolder('migql-project-');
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

function snippet(name: string, ...rest: string[]): string {
    return lines(`migration: ${name}`, ...rest);
}

const DELETE = ['parts:', '  - p:', '      do: delete from t'];

describe('Loading a project', () => {
    // M1.1-AC-04
    test('every snippet file below the folder is loaded, also in sub-folders', async () => {
        const project = await loadProject(folderWith({
            '20260302-0900-a.migql.yaml': snippet('20260302-0900-a', ...DELETE),
            'archive/2025/20250101-0900-b.migql.yaml': snippet('20250101-0900-b', ...DELETE),
            'notes.yaml': 'not: a snippet\n',
            'README.md': '# no snippet\n',
        }));

        expect(project.files).toEqual(['20260302-0900-a.migql.yaml', 'archive/2025/20250101-0900-b.migql.yaml']);
        expect(project.problems).toEqual([]);
    });

    // M4.4-AC-35
    test('the files are in the order of their characters, the same on every computer', async () => {
        const project = await loadProject(folderWith({
            'b/20260302-0900-a.migql.yaml': snippet('20260302-0900-a', ...DELETE),
            'Z/20260303-0900-b.migql.yaml': snippet('20260303-0900-b', ...DELETE),
            'a/20260304-0900-c.migql.yaml': snippet('20260304-0900-c', ...DELETE),
        }));

        expect(project.files).toEqual(['Z/20260303-0900-b.migql.yaml', 'a/20260304-0900-c.migql.yaml', 'b/20260302-0900-a.migql.yaml']);
    });

    // M1.1-AC-05
    test('a file that cannot be parsed does not stop the others, and every problem names its file', async () => {
        const project = await loadProject(folderWith({
            '20260302-0900-a.migql.yaml': snippet('20260302-0900-a', 'parts:', '  - p:', '      do: delete t'),
            '20260303-0900-b.migql.yaml': snippet('20260303-0900-b', 'parts:', '  - p:', '      when: true'),
            '20260304-0900-c.migql.yaml': snippet('20260304-0900-c', ...DELETE),
        }));

        expect(project.files).toHaveLength(3);
        expect(project.problems.map(problem => `${problem.file}:${problem.line}:${problem.column} ${problem.severity} ${problem.message}`)).toEqual([
            '20260302-0900-a.migql.yaml:4:18 error Expected "from", but found "t".',
            '20260303-0900-b.migql.yaml:3:5 error The part "p" has no operation. Add one of: do, insert, upsert, native, stop, or an action such as column-set-not-null.',
        ]);
    });
});

// M3.2-AC-20
describe('Warnings of a project', () => {
    test('a do with a statement for which an action exists is returned as a warning, not as an error', async () => {
        const project = await loadProject(folderWith({
            '20260302-0900-a.migql.yaml': snippet('20260302-0900-a', 'parts:', '  - p:', '      do: alter table customer alter column mail set not null'),
        }));

        expect(project.problems.map(problem => `${problem.file}:${problem.line}:${problem.column} ${problem.severity} ${problem.message}`)).toEqual([
            '20260302-0900-a.migql.yaml:4:11 warning do runs this statement as it is written. It reads all rows while nobody can use the table. ' +
                'The action "column-set-not-null" has the same result without that.',
        ]);
    });
});

describe('Checks across a project', () => {
    // M1.1-AC-06
    test('two snippets with the same slug are an error in both files, each naming the other', async () => {
        const project = await loadProject(folderWith({
            '20260302-0900-order-status.migql.yaml': snippet('20260302-0900-order-status', ...DELETE),
            '20260518-1000-order-status.migql.yaml': snippet('20260518-1000-order-status', ...DELETE),
            '20260519-1000-other.migql.yaml': snippet('20260519-1000-other', ...DELETE),
        }));

        expect(project.problems.map(problem => `${problem.file}:${problem.line}:${problem.column} ${problem.message}`)).toEqual([
            '20260302-0900-order-status.migql.yaml:1:12 The slug "order-status" is also used by 20260518-1000-order-status.migql.yaml. ' +
                'Slugs must be unique in a project, because snippets refer to each other by slug.',
            '20260518-1000-order-status.migql.yaml:1:12 The slug "order-status" is also used by 20260302-0900-order-status.migql.yaml. ' +
                'Slugs must be unique in a project, because snippets refer to each other by slug.',
        ]);
    });

    // M1.1-AC-07
    test('two snippets with the same uid are an error in both files, each naming the other', async () => {
        const project = await loadProject(folderWith({
            '20260302-0900-a.migql.yaml': snippet('20260302-0900-a', 'uid: 01JF2A6QW3ZK8M4T7R9B5X0C1D', ...DELETE),
            '20260303-0900-b.migql.yaml': snippet('20260303-0900-b', 'uid: 01JF2A6QW3ZK8M4T7R9B5X0C1D', ...DELETE),
        }));

        expect(project.problems.map(problem => `${problem.file}:${problem.line}:${problem.column} ${problem.message}`)).toEqual([
            '20260302-0900-a.migql.yaml:2:6 The uid "01JF2A6QW3ZK8M4T7R9B5X0C1D" is also used by 20260303-0900-b.migql.yaml. ' +
                'Every snippet needs a uid of its own; create a new one for the newer snippet.',
            '20260303-0900-b.migql.yaml:2:6 The uid "01JF2A6QW3ZK8M4T7R9B5X0C1D" is also used by 20260302-0900-a.migql.yaml. ' +
                'Every snippet needs a uid of its own; create a new one for the newer snippet.',
        ]);
    });

    // M1.1-AC-08
    test('ran is linked to a part in another file; unknown snippets and parts are errors', async () => {
        const project = await loadProject(folderWith({
            '20260518-1000-order-status.migql.yaml': snippet('20260518-1000-order-status', 'parts:', '  - link-status:', '      do: delete from t'),
            'repairs/20260622-0900-repair.migql.yaml': lines('repair: 20260622-0900-repair', ...partWhen('ran order-status.link-status from 1.2.0')),
            'repairs/20260623-0900-wrong-part.migql.yaml': lines('repair: 20260623-0900-wrong-part', ...partWhen('ran order-status.backfill')),
            'repairs/20260624-0900-wrong-snippet.migql.yaml': lines('repair: 20260624-0900-wrong-snippet', ...partWhen('ran orders.link-status')),
        }));

        expect(project.problems.map(problem => `${problem.file} ${problem.message}`)).toEqual([
            'repairs/20260623-0900-wrong-part.migql.yaml The snippet "order-status" has no part "backfill". Its parts: link-status.',
            'repairs/20260624-0900-wrong-snippet.migql.yaml No snippet is named "orders". Name the snippet without its date and time, then the part: <snippet>.<part>.',
        ]);
    });

    // M1.1-AC-09
    test('a snippet may refer to itself with ran', async () => {
        const project = await loadProject(folderWith({
            '20260518-1000-order-status.migql.yaml': snippet('20260518-1000-order-status',
                'parts:', '  - first:', '      do: delete from t', '  - second:', '      when: ran order-status.first', '      do: delete from u'),
        }));

        expect(project.problems).toEqual([]);
    });

    // M1.1-AC-10
    test('after a file changed, the checks run again for the other files', async () => {
        const folder = folderWith({
            '20260302-0900-a.migql.yaml': snippet('20260302-0900-a', ...DELETE),
            '20260303-0900-b.migql.yaml': snippet('20260303-0900-b', ...DELETE),
            '20260304-0900-c.migql.yaml': lines('repair: 20260304-0900-c', ...partWhen('ran b.p')),
        });
        const project = await loadProject(folder);
        expect(project.problems).toEqual([]);

        fs.renameSync(path.join(folder, '20260303-0900-b.migql.yaml'), path.join(folder, '20260303-0900-a.migql.yaml'));
        fs.writeFileSync(path.join(folder, '20260303-0900-a.migql.yaml'), snippet('20260303-0900-a', ...DELETE));
        await project.refresh();

        expect(project.problems.map(problem => `${problem.file} ${problem.message.split('.')[0]}`)).toEqual([
            '20260302-0900-a.migql.yaml The slug "a" is also used by 20260303-0900-a',
            '20260303-0900-a.migql.yaml The slug "a" is also used by 20260302-0900-a',
            '20260304-0900-c.migql.yaml No snippet is named "b"',
        ]);
    });

    test('a problem disappears when the other file is corrected', async () => {
        const folder = folderWith({
            '20260302-0900-a.migql.yaml': snippet('20260302-0900-a', 'uid: SAME', ...DELETE),
            '20260303-0900-b.migql.yaml': snippet('20260303-0900-b', 'uid: SAME', ...DELETE),
        });
        const project = await loadProject(folder);
        expect(project.problems).toHaveLength(2);

        fs.writeFileSync(path.join(folder, '20260303-0900-b.migql.yaml'), snippet('20260303-0900-b', 'uid: OTHER', ...DELETE));
        await project.refresh();

        expect(project.problems).toEqual([]);
    });
});

// M7.11-AC-06: the snippets of a release are in its release file, and in no folder
// M8.1-AC-06: an editor checks what the author has typed, which is not yet in the file.
describe('Loading a project with texts that stand in place of files', () => {
    test('a file is named to the caller as the caller names the folder: on Windows a path comes back with a small letter for the drive', () => {
        expect(asTheFolderIsWritten('C:\\Users\\Ada\\shop\\migrations', 'c:\\Users\\Ada\\shop\\migrations\\a.migql.yaml', path.win32))
            .toBe('C:\\Users\\Ada\\shop\\migrations\\a.migql.yaml');
        expect(asTheFolderIsWritten('C:\\Users\\Ada\\shop\\migrations', 'c:\\Users\\Ada\\shop\\archive\\2026\\a.migql.yaml', path.win32))
            .toBe('C:\\Users\\Ada\\shop\\archive\\2026\\a.migql.yaml');
        expect(asTheFolderIsWritten('/home/ada/shop/migrations', '/home/ada/shop/migrations/a.migql.yaml', path.posix)).toBe('/home/ada/shop/migrations/a.migql.yaml');
    });

    test('a file is read as the text that is given for it, and the other files from the disk', async () => {
        const folder = folderWith({
            '20260302-0900-a.migql.yaml': snippet('20260302-0900-a', 'uid: SAME', ...DELETE),
            '20260303-0900-b.migql.yaml': snippet('20260303-0900-b', 'uid: OTHER', ...DELETE),
        });
        const typed = new Map([[path.join(folder, '20260303-0900-b.migql.yaml'), snippet('20260303-0900-b', 'uid: SAME', ...DELETE)]]);

        const project = await loadProject(folder, { texts: file => typed.get(file) });

        expect(project.problems.map(problem => `${problem.file} ${problem.message.split('.')[0]}`)).toEqual([
            '20260302-0900-a.migql.yaml The uid "SAME" is also used by 20260303-0900-b',
            '20260303-0900-b.migql.yaml The uid "SAME" is also used by 20260302-0900-a',
        ]);
        expect(fs.readFileSync(path.join(folder, '20260303-0900-b.migql.yaml'), 'utf8')).toContain('uid: OTHER');
    });

    test('follows the text when it changes, and goes back to the file when the text is gone', async () => {
        const folder = folderWith({
            '20260302-0900-a.migql.yaml': snippet('20260302-0900-a', 'uid: SAME', ...DELETE),
            '20260303-0900-b.migql.yaml': snippet('20260303-0900-b', 'uid: OTHER', ...DELETE),
        });
        const file = path.join(folder, '20260303-0900-b.migql.yaml');
        const typed = new Map<string, string>();
        const project = await loadProject(folder, { texts: each => typed.get(each) });
        expect(project.problems).toEqual([]);

        typed.set(file, snippet('20260303-0900-b', 'uid: SAME', ...DELETE));
        await project.refresh();
        expect(project.problems).toHaveLength(2);

        typed.set(file, snippet('20260303-0900-b', 'uid: THIRD', ...DELETE));
        await project.refresh();
        expect(project.problems).toEqual([]);
        expect(project.snippets[1].snippet.$cstNode?.text).toContain('uid: THIRD');

        typed.delete(file);
        await project.refresh();
        expect(project.snippets[1].snippet.$cstNode?.text).toContain('uid: OTHER');
    });
});

describe('Loading snippets that are given as texts', () => {
    const A = snippet('20260302-0900-a', 'uid: 01JF2A6QW3ZK8M4T7R9B5X0C1D', ...DELETE);
    const B = snippet('20260309-1400-b', 'uid: 01JF4C9S2M7H5K3P8V6N1Y0E4R', 'parts:', '  - q:', '      when: ran a.p', '      do: delete from u');

    test('gives one project of them, in the order of their names, each with the checksums of its parts and under the name of its file', async () => {
        const project = await loadSnippetTexts([B, A]);
        const folder = await loadProject(folderWith({ '20260302-0900-a.migql.yaml': A, '20260309-1400-b.migql.yaml': B }));

        expect(project.problems).toEqual([]);
        expect(project.files).toEqual(['20260302-0900-a.migql.yaml', '20260309-1400-b.migql.yaml']);
        expect(project.snippets.map(each => [each.file, each.archived, [...each.checksums]])).toEqual(folder.snippets.map(each => [each.file, each.archived, [...each.checksums]]));
    });

    test('checks them like the files of a folder: a reference to a snippet that is not among them is an error', async () => {
        const project = await loadSnippetTexts([B]);

        expect(project.problems.map(each => `${each.file}:${each.line}: ${each.severity}`)).toEqual(['20260309-1400-b.migql.yaml:5: error']);
    });

    test('knows no release and no project file: nothing is guarded', async () => {
        // A project in which a release records the snippet with another checksum: for a file, the guard would warn.
        const folder = folderWith({ 'migace.yaml': '', 'migrations/20260302-0900-a.migql.yaml': A,
            'releases/1.0.0.yaml': lines('release: 1.0.0', 'date: 2026-03-20', 'based-on: []', 'snippets:', '  01JF2A6QW3ZK8M4T7R9B5X0C1D: { name: 20260302-0900-a, parts: { p: v1:000000000000 } }') });
        expect((await loadProject(path.join(folder, 'migrations'))).problems.map(each => each.severity)).toEqual(['warning']);
        const before = process.cwd();
        process.chdir(folder);
        try {
            expect((await loadSnippetTexts([A.replace('delete from t', 'delete from other')])).problems).toEqual([]);
        } finally {
            process.chdir(before);
        }
    });
});
