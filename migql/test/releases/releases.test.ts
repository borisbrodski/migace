import * as fs from 'node:fs';
import * as path from 'node:path';
import { afterEach, describe, expect, test } from 'vitest';
import { checksumsOfText } from '../../src/checksum/of-text.js';
import { type ReleasedSnippet, shortChecksum, writeReleaseFile } from '../../src/releases/release-file.js';
import { readReleases } from '../../src/releases/releases.js';
import { lines } from '../support.js';
import { temporaryFolder } from '../../../tools/testing/temporary-folder.js';

const folders: string[] = [];

function folderWith(files: Record<string, string>): string {
    const folder = temporaryFolder('migql-releases-');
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

describe('A release file with its snippets', () => {
    const LOYALTY = '01JF2A6QW3ZK8M4T7R9B5X0C1D';
    const REVIEW = '01JF4C9S2M7H5K3P8V6N1Y0E4R';
    const TEXTS: Record<string, string> = {
        [LOYALTY]: lines('migration: 20260302-0900-customer-loyalty', `uid: ${LOYALTY}`, 'parts:', '  - add-column:', '      do: alter table customer add column loyalty_points integer',
            '  - fill-existing:', '      do: update customer set loyalty_points = 0'),
        [REVIEW]: lines('migration: 20260309-1400-review-table', `uid: ${REVIEW}`, 'parts:', '  - create-table:', '      do: create table review (id bigint not null)'),
    };
    const recorded = (uid: string): ReleasedSnippet => ({
        name: /^migration: (\S+)/.exec(TEXTS[uid])![1], parts: new Map([...checksumsOfText(TEXTS[uid])].map(([part, checksum]) => [part, shortChecksum(checksum)])),
    });
    /** The release 1.1.0 with the two snippets, written by the tool, and then edited as a person could. */
    const written = (edit: (text: string) => string = text => text, changed: string[] = []) => edit(writeReleaseFile({
        release: '1.1.0', date: '2026-03-20', basedOn: [],
        snippets: new Map([LOYALTY, REVIEW].filter(uid => !changed.includes(uid)).map(uid => [uid, recorded(uid)])),
        changed: new Map(changed.map(uid => [uid, { ...recorded(uid), reason: 'A reason' }])),
        texts: new Map(Object.entries(TEXTS)),
        objects: [{ kind: 'view', name: 'v_customer', statement: 'create view v_customer as select id from customer' }],
    }));
    const NEVER = 'A release file is written by "mig release" and never edited.';

    // M7.11-AC-02
    test('is read with the text of every snippet, which the records of the snippet carry', () => {
        const releases = readReleases(folderWith({ '1.1.0.yaml': written() }));

        expect(releases.problems).toEqual([]);
        expect(releases.set.records(LOYALTY)).toEqual([{ release: '1.1.0', uid: LOYALTY, ...recorded(LOYALTY), text: TEXTS[LOYALTY] }]);
    });

    test('of the form before is read as before: its records have no text', () => {
        const releases = readReleases(folderWith({ '1.0.0.yaml': release('1.0.0', [], 'A: { name: 20260302-0900-a, parts: { p: v1:9f3e21ab77c0 } }') }));

        expect(releases.set.records('A')).toEqual([{ release: '1.0.0', uid: 'A', name: '20260302-0900-a', parts: new Map([['p', 'v1:9f3e21ab77c0']]) }]);
    });

    // M7.11-AC-04
    test('whose copy of a snippet does not give a recorded checksum was edited: an error with the file, the snippet and the part', () => {
        const releases = readReleases(folderWith({ '1.1.0.yaml': written(text => text.replace('set loyalty_points = 0', 'set loyalty_points = 1')) }));

        expect(shown(releases.problems)).toEqual([`1.1.0.yaml:19:5: The release file was edited: its copy of the snippet 20260302-0900-customer-loyalty (${LOYALTY}) `
            + `does not give the recorded checksum of the part "fill-existing". ${NEVER}`]);
        expect(releases.files).toEqual([]);
    });

    // M7.15-AC-04: the checksums are those of the parts; the digest is that of the whole text
    test.each([
        ['a comment and a space', (text: string) => text.replace('set loyalty_points = 0', 'set   loyalty_points = 0   # nobody has points')],
        ['a doc', (text: string) => text.replace('      - fill-existing:\n', '      - fill-existing:\n          doc: Nobody has points yet.\n')],
        ['a comment before its first line', (text: string) => text.replace('  - migration: 20260302-0900-customer-loyalty\n', '  - # The points of a customer.\n    migration: 20260302-0900-customer-loyalty\n')],
    ])('whose copy of a snippet differs in %s only was edited too: its text does not give the recorded digest', (_, edit) => {
        const releases = readReleases(folderWith({ '1.1.0.yaml': written(edit) }));

        expect(shown(releases.problems)).toEqual([`1.1.0.yaml:19:5: The release file was edited: its copy of the snippet 20260302-0900-customer-loyalty (${LOYALTY}) `
            + `does not give the recorded digest of its text. ${NEVER}`]);
        expect(releases.files).toEqual([]);
    });

    // M7.15-AC-04
    test('whose statement of an object differs from what was written was edited: an error with the file and the object', () => {
        const releases = readReleases(folderWith({ '1.1.0.yaml': written(text => text.replace('select id from customer', 'select id, name from customer')) }));

        expect(shown(releases.problems)).toEqual([`1.1.0.yaml:14:5: The release file was edited: the statement of the view v_customer does not give its recorded digest. ${NEVER}`]);
    });

    // M7.15-AC-04
    test('that lost a digest, or has one for what it does not have, was edited', () => {
        const without = readReleases(folderWith({ '1.1.0.yaml': written(text => text.replace(/^ {2}view v_customer: t1:.*\n/m, '').replace(new RegExp(`^  ${REVIEW}: t1:.*\\n`, 'm'), '')) }));
        const more = readReleases(folderWith({ '1.1.0.yaml': written(text => text.replace('digests:\n', 'digests:\n  view v_gone: t1:9f3e21ab77c0\n')) }));

        expect(shown(without.problems)).toEqual([
            `1.1.0.yaml:24:5: The release file was edited: its copy of the snippet 20260309-1400-review-table (${REVIEW}) has no digest under "digests". ${NEVER}`,
            `1.1.0.yaml:12:5: The release file was edited: the view v_customer has no digest under "digests". ${NEVER}`,
        ]);
        expect(shown(more.problems)).toEqual([`1.1.0.yaml:10:3: The release file was edited: "digests" has view v_gone, which the file does not have. ${NEVER}`]);
    });

    // M7.11-AC-04
    test.each([
        ['a part more', (text: string) => text.replace('      - fill-existing:', '      - one-more:\n          do: delete from customer\n      - fill-existing:'), '19:5', 'has the part "one-more", which the file does not record'],
        ['a part less', (text: string) => text.replace('      - fill-existing:\n          do: update customer set loyalty_points = 0\n', ''), '19:5', 'has no part "fill-existing"'],
        ['another name', (text: string) => text.replace('migration: 20260302-0900-customer-loyalty', 'migration: 20260302-0800-customer-loyalty'), '19:5', 'has the name 20260302-0800-customer-loyalty'],
    ])('whose copy of a snippet has %s was edited', (_, edit, place, what) => {
        const releases = readReleases(folderWith({ '1.1.0.yaml': written(edit) }));

        expect(shown(releases.problems)).toEqual([`1.1.0.yaml:${place}: The release file was edited: its copy of the snippet 20260302-0900-customer-loyalty (${LOYALTY}) ${what}. ${NEVER}`]);
    });

    // M7.11-AC-04
    test('lacks a snippet that it records, or has one that it does not record: an error at the record, and at the copy', () => {
        const without = readReleases(folderWith({ '1.1.0.yaml': written(text => text.slice(0, text.indexOf('  - migration: 20260309-1400-review-table'))) }));
        const more = readReleases(folderWith({ '1.1.0.yaml': written(text => text.replace(/^ {2}01JF4C.*\n/m, '')) }));

        expect(shown(without.problems)).toEqual([`1.1.0.yaml:8:3: The release file was edited: the snippet 20260309-1400-review-table (${REVIEW}) is recorded, and the list "snippets" does not have it. ${NEVER}`]);
        expect(shown(more.problems)).toEqual([`1.1.0.yaml:25:5: The release file was edited: the list "snippets" has the snippet ${REVIEW}, which the file does not record. ${NEVER}`]);
    });

    // M7.11 choice 1
    test('has the copy of a snippet that changed on purpose in the same list, and checks it in the same way', () => {
        expect(readReleases(folderWith({ '1.1.0.yaml': written(undefined, [LOYALTY]) })).problems).toEqual([]);
        expect(shown(readReleases(folderWith({ '1.1.0.yaml': written(text => text.replace('set loyalty_points = 0', 'set loyalty_points = 1'), [LOYALTY]) })).problems))
            .toEqual([expect.stringContaining('does not give the recorded checksum of the part "fill-existing"')]);
    });
});
