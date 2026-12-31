import { describe, expect, test } from 'vitest';
import { comparisonOf, guard, type GuardFinding, type GuardSnippet, MANY_SNIPPETS, messageOf, ReleaseSet, toRelease } from '../../src/releases/guard.js';
import type { ReleaseFile } from '../../src/releases/release-file.js';

const sum = (text: string) => `v1:${text.padEnd(64, '0')}`;
const short = (text: string) => `v1:${text.padEnd(12, '0')}`;

type Parts = Record<string, string>;
const partsOf = (parts: Parts) => new Map(Object.entries(parts).map(([name, text]) => [name, short(text)]));

/** The name that a snippet of the tests has, and that a release records for it unless the test gives another. */
const nameOf = (uid: string) => `20260302-0900-${uid.toLowerCase()}`;

function release(name: string, basedOn: string[], snippets: Record<string, Parts> = {}, changed: Record<string, Parts> = {}, names: Record<string, string> = {}): ReleaseFile {
    return {
        release: name, date: '2026-03-20', basedOn,
        snippets: new Map(Object.entries(snippets).map(([uid, parts]) => [uid, { name: names[uid] ?? nameOf(uid), parts: partsOf(parts) }])),
        changed: new Map(Object.entries(changed).map(([uid, parts]) => [uid, { name: names[uid] ?? nameOf(uid), parts: partsOf(parts), reason: 'a reason' }])),
    };
}

function snippet(uid: string, parts: Parts, more: Partial<GuardSnippet> = {}): GuardSnippet {
    return { uid, name: nameOf(uid), parts: Object.entries(parts).map(([name, text]) => ({ name, formerNames: [], checksum: sum(text) })), ...more };
}

const kinds = (findings: ReturnType<typeof guard>) => findings.map(each => `${each.kind} ${each.uid}${'part' in each ? `.${each.part}` : ''}${'releases' in each ? ` (${each.releases.join(', ')})` : ''}`);

describe('The releases of a project', () => {
    // M7.1-AC-05, choice 2
    test('that no other release builds on are what the next release builds on', () => {
        expect(new ReleaseSet([]).heads()).toEqual([]);
        expect(new ReleaseSet([release('1.0.0', [])]).heads()).toEqual(['1.0.0']);
        expect(new ReleaseSet([release('1.0.0', []), release('1.1.0', ['1.0.0'])]).heads()).toEqual(['1.1.0']);
    });

    test('can be two after a merge of a release line, in the order of their characters', () => {
        const set = new ReleaseSet([release('1.2.0', ['1.1.0']), release('1.0.0', []), release('1.1.1', ['1.1.0']), release('1.1.0', ['1.0.0'])]);

        expect(set.heads()).toEqual(['1.1.1', '1.2.0']);
    });

    test('know every record of a snippet, and the newest ones: those of the releases that nothing builds on', () => {
        const set = new ReleaseSet([
            release('1.0.0', [], { A: { p: 'aa' }, B: { p: 'bb' } }),
            release('1.1.0', ['1.0.0'], {}, { A: { p: 'a2' } }),
            release('1.1.1', ['1.1.0'], { C: { p: 'cc' } }),
        ]);

        expect(set.records('A').map(each => each.release)).toEqual(['1.0.0', '1.1.0']);
        expect(set.current('A').map(each => each.release)).toEqual(['1.1.0']);
        expect(set.current('B').map(each => each.release)).toEqual(['1.0.0']);
        expect(set.current('C').map(each => each.release)).toEqual(['1.1.1']);
        expect(set.current('D')).toEqual([]);
        expect(set.uids()).toEqual(['A', 'B', 'C']);
    });

    test('give two newest records where two release lines disagree, and one where they agree', () => {
        const set = new ReleaseSet([
            release('1.0.0', [], { A: { p: 'aa' }, B: { p: 'bb' } }),
            release('1.0.1', ['1.0.0'], {}, { A: { p: 'a2' } }),
            release('1.1.0', ['1.0.0'], { C: { p: 'cc' } }),
        ]);

        expect(set.current('A').map(each => each.release)).toEqual(['1.0.1', '1.0.0']);
        expect(set.current('B').map(each => each.release)).toEqual(['1.0.0']);
    });

    test('that build on each other in a ring are read without an end that never comes', () => {
        const set = new ReleaseSet([release('1', ['2'], { A: { p: 'aa' } }), release('2', ['1'])]);

        expect(set.heads()).toEqual([]);
        expect(set.current('A')).toEqual([]);
        expect(set.records('A')).toHaveLength(1);
    });

    test('with a ring below a release that nothing builds on are read to an end, too', () => {
        const set = new ReleaseSet([release('3', ['1']), release('1', ['2'], { A: { p: 'aa' } }), release('2', ['1'])]);

        expect(set.heads()).toEqual(['3']);
        expect(set.current('A').map(each => each.release)).toEqual(['1']);
        expect(set.current('B')).toEqual([]);
    });
});

describe('What a database at a release has run', () => {
    const at = (set: ReleaseSet, name: string) => set.at(name).map(each => `${each.name.slice(-1)} of ${each.release}`);

    // M7.11 choice 2
    test('is every snippet of the release and of those it builds on, each as its newest release on that way has it, in the order of the names', () => {
        const set = new ReleaseSet([
            release('1.0.0', [], { B: { p: 'bb' }, A: { p: 'aa' } }),
            release('1.1.0', ['1.0.0'], { C: { p: 'cc' } }, { A: { p: 'a2' } }),
            release('1.2.0', ['1.1.0'], {}, { A: { p: 'a3' } }),
        ]);

        expect(at(set, '1.0.0')).toEqual(['a of 1.0.0', 'b of 1.0.0']);
        expect(at(set, '1.1.0')).toEqual(['a of 1.1.0', 'b of 1.0.0', 'c of 1.1.0']);
        expect(at(set, '1.2.0')).toEqual(['a of 1.2.0', 'b of 1.0.0', 'c of 1.1.0']);
        expect(at(set, '0.9.0')).toEqual([]);
    });

    test('has nothing of a release line that the release does not build on', () => {
        const set = new ReleaseSet([release('1.0.0', [], { A: { p: 'aa' } }), release('1.0.1', ['1.0.0'], { B: { p: 'bb' } }), release('1.1.0', ['1.0.0'], { C: { p: 'cc' } })]);

        expect(at(set, '1.1.0')).toEqual(['a of 1.0.0', 'c of 1.1.0']);
    });

    test('takes, after a merge, the record of the line that changed the snippet, whichever line is named first', () => {
        const lines = (basedOn: string[]) => new ReleaseSet([
            release('1.0.0', [], { A: { p: 'aa' } }),
            release('1.0.1', ['1.0.0'], { B: { p: 'bb' } }),
            release('1.1.0', ['1.0.0'], {}, { A: { p: 'a2' } }),
            release('1.1.1', basedOn),
        ]);

        expect(at(lines(['1.0.1', '1.1.0']), '1.1.1')).toEqual(['a of 1.1.0', 'b of 1.0.1']);
        expect(at(lines(['1.1.0', '1.0.1']), '1.1.1')).toEqual(['a of 1.1.0', 'b of 1.0.1']);
    });

    test('is read to an end where releases build on each other in a ring', () => {
        const set = new ReleaseSet([release('1', ['2'], { A: { p: 'aa' } }), release('2', ['1'])]);

        expect(at(set, '2')).toEqual(['a of 1']);
    });
});

// M7.12-AC-11
describe('The oldest release that has given snippets', () => {
    const set = new ReleaseSet([
        release('1.0.0', [], { A: { p: 'aa' } }),
        release('1.1.0', ['1.0.0'], { B: { p: 'bb' } }),
        release('1.1.1', ['1.1.0'], { C: { p: 'cc' } }),
        release('1.2.0', ['1.1.0'], { C: { p: 'cc' }, D: { p: 'dd' } }),
        release('1.2.1', ['1.1.1', '1.2.0']),
    ]);

    test('is the first release on its line that has them all: the release at which a baseline with these snippets stands', () => {
        expect(set.oldestWith(['A'])).toEqual(['1.0.0']);
        expect(set.oldestWith(['B', 'A'])).toEqual(['1.1.0']);
        expect(set.oldestWith(['A', 'B', 'D'])).toEqual(['1.2.0']);
    });

    test('are two where two release lines each have them first', () => {
        expect(set.oldestWith(['C'])).toEqual(['1.1.1', '1.2.0']);
    });

    test('is none for no snippet, and for a snippet that no release has', () => {
        expect(set.oldestWith([])).toEqual([]);
        expect(set.oldestWith(['A', 'Z'])).toEqual([]);
    });
});

// M7.15-AC-07
describe('Whether a project ever shipped a view, function, procedure or trigger', () => {
    const view = { kind: 'view', name: 'v_totals', statement: 'create view v_totals as select 1 as one;' };

    test('is read from the objects of its release files, of any release', () => {
        expect(new ReleaseSet([{ ...release('1.0.0', []), objects: [view] }, { ...release('1.1.0', ['1.0.0']), objects: [] }]).shippedObjects()).toBe(true);
    });

    test('is read from the digests of a release file of the form before', () => {
        expect(new ReleaseSet([{ ...release('1.0.0', []), definitions: new Map([['view v_totals', 'd1']]) }]).shippedObjects()).toBe(true);
    });

    test('is no for releases without any, and for no release', () => {
        expect(new ReleaseSet([{ ...release('1.0.0', []), objects: [], definitions: new Map() }, release('1.1.0', ['1.0.0'])]).shippedObjects()).toBe(false);
        expect(new ReleaseSet([]).shippedObjects()).toBe(false);
    });
});

describe('The guard of released snippets', () => {
    const set = new ReleaseSet([release('1.0.0', [], { A: { one: 'a1', two: 'a2' } })]);

    // M7.1-AC-10
    test('passes a released snippet that is as it was released', () => {
        expect(guard([snippet('A', { one: 'a1', two: 'a2' })], set)).toEqual([]);
    });

    // M7.1-AC-10
    test('finds a part whose checksum no release records for it, and names the release', () => {
        expect(kinds(guard([snippet('A', { one: 'a1', two: 'xx' })], set))).toEqual(['edited A.two (1.0.0)']);
    });

    // The checksum of another part of the same snippet is not the checksum of this part.
    test('finds a part that took the content of another part', () => {
        expect(kinds(guard([snippet('A', { one: 'a2', two: 'a2' })], set))).toEqual(['edited A.one (1.0.0)']);
    });

    // M7.1-AC-11
    test('finds a part that was added to a released snippet, and one that is missing from it', () => {
        expect(kinds(guard([snippet('A', { one: 'a1', two: 'a2', three: 'a3' })], set))).toEqual(['added A.three (1.0.0)']);
        expect(kinds(guard([snippet('A', { one: 'a1' })], set))).toEqual(['missing A.two (1.0.0)']);
    });

    // M7.1-AC-11
    test('takes a part that was renamed with former-names as the same part', () => {
        const renamed: GuardSnippet = { ...snippet('A', { one: 'a1' }), parts: [{ name: 'one', formerNames: [], checksum: sum('a1') }, { name: 'second', formerNames: ['other', 'two'], checksum: sum('a2') }] };

        expect(guard([renamed], set)).toEqual([]);
        expect(kinds(guard([{ ...renamed, parts: [renamed.parts[0], { ...renamed.parts[1], checksum: sum('xx') }] }], set))).toEqual(['edited A.second (1.0.0)']);
    });

    // M7.1-AC-14
    test('leaves a snippet alone that no release lists', () => {
        expect(guard([snippet('A', { one: 'a1', two: 'a2' }), snippet('B', { any: 'thing' })], set)).toEqual([]);
    });

    // M7.1-AC-13
    test('finds a released snippet whose file is gone, at the release that has it', () => {
        expect(kinds(guard([], set))).toEqual(['gone A (1.0.0)']);
    });

    // A part passes when at least one release file has its checksum.
    test('passes the version of any release, also an older one, and both versions of two release lines', () => {
        const lines = new ReleaseSet([
            release('1.0.0', [], { A: { one: 'a1', two: 'a2' } }),
            release('1.0.1', ['1.0.0'], {}, { A: { one: 'a1' } }),
            release('1.1.0', ['1.0.0'], {}, { A: { one: 'b1', two: 'a2' } }),
        ]);

        expect(guard([snippet('A', { one: 'a1', two: 'a2' })], lines)).toEqual([]);
        expect(guard([snippet('A', { one: 'a1' })], lines)).toEqual([]);
        expect(guard([snippet('A', { one: 'b1', two: 'a2' })], lines)).toEqual([]);
        expect(kinds(guard([snippet('A', { one: 'c1', two: 'a2' })], lines))).toEqual(['edited A.one (1.0.1, 1.1.0)']);
    });

    test('takes a part as missing only when every newest record has it', () => {
        const changed = new ReleaseSet([release('1.0.0', [], { A: { one: 'a1', two: 'a2' } }), release('1.1.0', ['1.0.0'], {}, { A: { one: 'a1' } })]);

        expect(guard([snippet('A', { one: 'a1' })], changed)).toEqual([]);
    });

    test('does not take a part as missing that one of two newest records has not, whichever comes first', () => {
        const lines = new ReleaseSet([
            release('1.0.0', [], { A: { one: 'a1', two: 'a2' } }),
            release('1.0.1', ['1.0.0'], {}, { A: { one: 'a1', two: 'a3' } }),
            release('1.1.0', ['1.0.0'], {}, { A: { one: 'a1' } }),
        ]);

        expect(lines.current('A').map(each => each.release)).toEqual(['1.0.1', '1.1.0']);
        expect(guard([snippet('A', { one: 'a1' })], lines)).toEqual([]);
    });

    // M7.1-AC-17
    test('passes edited, added and missing parts of a snippet that says why it changed', () => {
        const findings = guard([snippet('A', { one: 'xx', three: 'a3' }, { changed: 'The first part forgot the old rows' })], set);

        expect(kinds(findings)).toEqual(['edited A.one (1.0.0)', 'added A.three (1.0.0)', 'missing A.two (1.0.0)']);
        expect(findings.every(each => 'excused' in each && each.excused)).toBe(true);
    });

    // M7.1-AC-17
    test.each(['', '   ', ' \n '])('does not pass a snippet whose "changed" has no text: "%s"', changed => {
        const findings = guard([snippet('A', { one: 'xx', two: 'a2' }, { changed })], set);

        expect(findings).toEqual([{ kind: 'edited', uid: 'A', part: 'one', releases: ['1.0.0'], excused: false, reasonMissing: true }]);
    });

    // M7.1-AC-20
    test('finds a "changed" that has no effect: on a snippet that is not released, or that has no edited part', () => {
        expect(guard([snippet('B', { any: 'thing' }, { changed: 'why' })], set).filter(each => each.uid === 'B')).toEqual([{ kind: 'changed-without-effect', uid: 'B', why: 'not-released' }]);
        expect(guard([snippet('A', { one: 'a1', two: 'a2' }, { changed: 'why' })], set)).toEqual([{ kind: 'changed-without-effect', uid: 'A', why: 'not-edited' }]);
        expect(guard([snippet('A', { one: 'a1', two: 'a2' }, { changed: '' })], set)).toEqual([{ kind: 'changed-without-effect', uid: 'A', why: 'not-edited' }]);
    });

    // M7.1-AC-16
    test('says so when released parts of many snippets differ at once', () => {
        const uids = Array.from({ length: MANY_SNIPPETS }, (_, index) => `S${index}`);
        const many = new ReleaseSet([release('1.0.0', [], Object.fromEntries(uids.map(uid => [uid, { p: 'aa' }])))]);

        const all = guard(uids.map(uid => snippet(uid, { p: 'xx' })), many);
        const fewer = guard(uids.map((uid, index) => snippet(uid, { p: index === 0 ? 'aa' : 'xx' })), many);

        expect(all.map(each => 'many' in each && each.many)).toEqual(uids.map(() => MANY_SNIPPETS));
        expect(fewer.some(each => 'many' in each && each.many !== undefined)).toBe(false);
    });

    test('does not count the snippets that say why they changed among the many', () => {
        const uids = Array.from({ length: MANY_SNIPPETS }, (_, index) => `S${index}`);
        const many = new ReleaseSet([release('1.0.0', [], Object.fromEntries(uids.map(uid => [uid, { p: 'aa' }])))]);

        const findings = guard(uids.map((uid, index) => snippet(uid, { p: 'xx' }, index === 0 ? { changed: 'why' } : {})), many);

        expect(findings.some(each => 'many' in each && each.many !== undefined)).toBe(false);
    });
});

// M7.7-AC-02, M7.7-AC-03
describe('The name of a released snippet', () => {
    const set = new ReleaseSet([release('1.0.0', [], { A: { one: 'a1' } })]);
    const moved = (more: Partial<GuardSnippet> = {}) => snippet('A', { one: 'a1' }, { name: '20260101-0900-a', ...more });

    test('that differs from the name of its newest record is a finding, with the released name and the release', () => {
        expect(guard([moved()], set)).toEqual([{ kind: 'renamed', uid: 'A', released: ['20260302-0900-a'], releases: ['1.0.0'], excused: false }]);
    });

    test('that is the released one is no finding', () => {
        expect(guard([snippet('A', { one: 'a1' })], set)).toEqual([]);
    });

    test('counts with its slug too, not only with its time stamp', () => {
        expect(kinds(guard([snippet('A', { one: 'a1' }, { name: '20260302-0900-b' })], set))).toEqual(['renamed A (1.0.0)']);
    });

    test('passes with a reason, and asks for the reason when "changed" has no text', () => {
        expect(guard([moved({ changed: 'It must run before the snippet B' })], set)).toMatchObject([{ kind: 'renamed', excused: true }]);
        expect(guard([moved({ changed: ' ' })], set)).toMatchObject([{ kind: 'renamed', excused: false, reasonMissing: true }]);
    });

    test('a "changed" on a snippet with another name is not without effect', () => {
        expect(kinds(guard([moved({ changed: 'a reason' })], set))).toEqual(['renamed A (1.0.0)']);
    });

    test('is compared with the newest record: a release that records the new name makes it the released name', () => {
        const later = new ReleaseSet([release('1.0.0', [], { A: { one: 'a1' } }), release('1.1.0', ['1.0.0'], {}, { A: { one: 'a1' } }, { A: '20260101-0900-a' })]);

        expect(guard([moved()], later)).toEqual([]);
        expect(guard([snippet('A', { one: 'a1' })], later)).toEqual([{ kind: 'renamed', uid: 'A', released: ['20260101-0900-a'], releases: ['1.1.0'], excused: false }]);
    });

    test('passes when one of two release lines has it; with neither, both names are given', () => {
        const lines = new ReleaseSet([release('1.0.0', [], { A: { one: 'a1' } }), release('1.0.1', ['1.0.0'], {}, { A: { one: 'a1' } }, { A: '20260101-0900-a' }),
            release('1.1.0', ['1.0.0'], {}, { A: { one: 'a1' } }, { A: '20260201-0900-a' })]);

        expect(guard([moved()], lines)).toEqual([]);
        expect(guard([snippet('A', { one: 'a1' })], lines)).toEqual([{ kind: 'renamed', uid: 'A', released: ['20260101-0900-a', '20260201-0900-a'], releases: ['1.0.1', '1.1.0'], excused: false }]);
    });

    test('stands together with the findings of its parts', () => {
        expect(kinds(guard([snippet('A', { one: 'xx' }, { name: '20260101-0900-a' })], set))).toEqual(['renamed A (1.0.0)', 'edited A.one (1.0.0)']);
    });

    // M7.7-AC-05
    test('is the name that a finding of a snippet that is gone carries: the one of its newest record', () => {
        expect(guard([], set)).toEqual([{ kind: 'gone', uid: 'A', name: '20260302-0900-a', releases: ['1.0.0'] }]);
    });
});

describe('The message of a finding of the guard', () => {
    const a = snippet('A', { one: 'a1' });
    const edited: Extract<GuardFinding, { kind: 'edited' }> = { kind: 'edited', uid: 'A', part: 'one', releases: ['1.0.0'], excused: false };

    // M7.1-AC-10
    test('names the snippet, the part and the release, and gives both ways out', () => {
        expect(messageOf(edited, a)).toBe('The part "one" of the released snippet 20260302-0900-a (A) differs from what release 1.0.0 shipped. '
            + 'Undo the edit, or if the change is intended add "changed: <reason>" to the snippet.');
    });

    test('names two releases', () => {
        expect(messageOf({ ...edited, releases: ['1.0.1', '1.1.0'] }, a)).toContain('differs from what the releases 1.0.1 and 1.1.0 shipped.');
    });

    // M7.1-AC-11
    test('says what happened to a part that was added or is missing', () => {
        expect(messageOf({ ...edited, kind: 'added' }, a)).toBe('The part "one" was added to the released snippet 20260302-0900-a (A): release 1.0.0 shipped the snippet without it. '
            + 'Remove the part, or if the change is intended add "changed: <reason>" to the snippet.');
        expect(messageOf({ ...edited, kind: 'missing' }, a)).toBe('The part "one" is missing from the released snippet 20260302-0900-a (A): release 1.0.0 shipped it. '
            + 'Put the part back, or if the change is intended add "changed: <reason>" to the snippet. A part that got another name keeps the old one in "former-names".');
    });

    // M7.32-AC-26: a run takes a part that the ledger does not know by its name or its former names as a new part.
    test('where a snippet lacks a part and has a new one, both messages say that an installation which ran the one runs the other as a new part, and that former-names says that the two are one', () => {
        const [added, missing] = guard([snippet('A', { link: 'a1' })], new ReleaseSet([release('1.0.0', [], { A: { lnik: 'a1' } })]));

        expect([added.kind, missing.kind]).toEqual(['added', 'missing']);
        expect(messageOf(added, a)).toBe('The part "link" was added to the released snippet 20260302-0900-a (A): release 1.0.0 shipped the snippet without it. '
            + 'Remove the part, or if the change is intended add "changed: <reason>" to the snippet. '
            + 'An installation that ran the part "lnik" runs this part as a new one: a run finds a part by its name or by its former names. If this is that part under another name, say so at the part: former-names: lnik');
        expect(messageOf(missing, a)).toBe('The part "lnik" is missing from the released snippet 20260302-0900-a (A): release 1.0.0 shipped it. '
            + 'Put the part back, or if the change is intended add "changed: <reason>" to the snippet. '
            + 'An installation that ran this part runs the part "link" as a new one: a run finds a part by its name or by its former names. If that is this part under another name, say so at that part: former-names: lnik');
    });

    test('a part that is only missing, or only added, keeps its message', () => {
        const [missing] = guard([snippet('A', { one: 'a1' })], new ReleaseSet([release('1.0.0', [], { A: { one: 'a1', two: 'a2' } })]));

        expect(messageOf(missing, a)).toMatch(/A part that got another name keeps the old one in "former-names"\.$/);
    });

    // M7.1-AC-17
    test('says that the reason is missing when "changed" has no text', () => {
        expect(messageOf({ ...edited, reasonMissing: true }, a)).toBe('The part "one" of the released snippet 20260302-0900-a (A) differs from what release 1.0.0 shipped. '
            + 'The reason is missing: write it behind "changed:", or undo the edit.');
    });

    // M7.1-AC-13
    test('of a snippet that is gone names the release and says how to stop a snippet', () => {
        expect(messageOf({ kind: 'gone', uid: 'A', name: '20260302-0900-a', releases: ['1.0.0'] })).toBe('The snippet 20260302-0900-a (A) is gone: release 1.0.0 shipped it, and no snippet file has this uid. '
            + 'A released snippet is never deleted. Put the file back, and give it "retired: <reason>" if it must not run any more.');
    });

    // M7.7-AC-02, M7.7-AC-05
    test('of a snippet with another name than the released one names both names and the release, says what the time stamp decides, and gives both ways out', () => {
        const renamed: Extract<GuardFinding, { kind: 'renamed' }> = { kind: 'renamed', uid: 'A', released: ['20260201-0900-a'], releases: ['1.0.0'], excused: false };

        expect(messageOf(renamed, a)).toBe('The released snippet 20260302-0900-a (A) has another name than the one that release 1.0.0 shipped: 20260201-0900-a. '
            + 'The time stamp in the name decides the order in which a database runs the snippets. '
            + 'Give the file its released name back, or if the change is intended add "changed: <reason>" to the snippet.');
        expect(messageOf({ ...renamed, reasonMissing: true }, a)).toBe('The released snippet 20260302-0900-a (A) has another name than the one that release 1.0.0 shipped: 20260201-0900-a. '
            + 'The time stamp in the name decides the order in which a database runs the snippets. '
            + 'The reason is missing: write it behind "changed:", or give the file its released name back.');
        expect(messageOf({ ...renamed, released: ['20260201-0900-a', '20260101-0900-a'], releases: ['1.0.1', '1.1.0'] }, a))
            .toContain('than the ones that the releases 1.0.1 and 1.1.0 shipped: 20260201-0900-a and 20260101-0900-a. ');
    });

    // M7.1-AC-20
    test('of a "changed" without effect says why it has none', () => {
        expect(messageOf({ kind: 'changed-without-effect', uid: 'A', why: 'not-released' }, a)).toBe('"changed" has no effect: no release lists the snippet 20260302-0900-a (A), so it can be edited freely. Remove the line.');
        expect(messageOf({ kind: 'changed-without-effect', uid: 'A', why: 'not-edited' }, a)).toBe('"changed" has no effect: neither a part nor the name of the snippet 20260302-0900-a (A) differs from what was released. Remove the line.');
    });

    // M7.1-AC-16
    test('says that many differences at once may be a defect of MIG-Ace, and names the rule of the checksums', () => {
        expect(messageOf({ ...edited, many: 7 }, a)).toBe('The part "one" of the released snippet 20260302-0900-a (A) differs from what release 1.0.0 shipped. '
            + 'Undo the edit, or if the change is intended add "changed: <reason>" to the snippet. '
            + 'Released parts of 7 snippets differ at once. If nobody edited them, this may be a defect of MIG-Ace in the rule v1 of the checksums: please report it.');
    });
});

// M7.11-AC-05
describe('The comparison of a released part with the part as its file has it', () => {
    const RELEASED = ['- link-status:', '    doc: Sets the status.', '    do: |', '      update orders', '      set status_id = 1', '      where status_id is null'];

    test('shows the lines that only the release has with -, and those that only the file has with +, in the order of the part', () => {
        const now = ['- link-status:', '    doc: Sets the status.', '    do: |', '      update orders o', '      set status_id = 2', '      where status_id is null', '    batch: 100'];

        expect(comparisonOf('1.2.0', RELEASED, now)).toEqual([
            '  release 1.2.0 (-) and the file (+):',
            '    -       update orders',
            '    -       set status_id = 1',
            '    +       update orders o',
            '    +       set status_id = 2',
            '    +     batch: 100',
        ]);
    });

    test('takes the indentation that all lines share away, and does not count spaces at the end of a line', () => {
        const indented = (lines: string[]) => lines.map(line => `      ${line}  `);

        expect(comparisonOf('1.2.0', indented(RELEASED), indented(RELEASED.map(line => line.replace('= 1', '= 2'))))).toEqual([
            '  release 1.2.0 (-) and the file (+):',
            '    -       set status_id = 1',
            '    +       set status_id = 2',
        ]);
    });

    test('is nothing where no line differs', () => {
        expect(comparisonOf('1.2.0', RELEASED, RELEASED.map(line => `  ${line}`))).toEqual([]);
    });

    test('is cut after twelve lines, with the number of the lines that are left out', () => {
        const long = (text: string) => Array.from({ length: 10 }, (_, index) => `${text} ${index}`);

        const lines = comparisonOf('1.2.0', long('old'), long('new'));

        expect(lines).toHaveLength(14);
        expect(lines.slice(10)).toEqual(['    - old 9', '    + new 0', '    + new 1', '    … 8 more lines']);
        expect(comparisonOf('1.2.0', long('old').slice(0, 6), long('new').slice(0, 6))).toHaveLength(13);
        expect(comparisonOf('1.2.0', long('old').slice(0, 7), long('new').slice(0, 6)).at(-1)).toBe('    … 1 more line');
    });
});

describe('What a new release lists', () => {
    const first = new ReleaseSet([release('1.0.0', [], { A: { one: 'a1', two: 'a2' } })]);

    // M7.1-AC-01, M7.1-AC-03
    test('is every snippet that no release has yet, with its parts in their order', () => {
        const listed = toRelease([snippet('A', { one: 'a1', two: 'a2' }), snippet('B', { z: 'b1', a: 'b2' })], first);

        expect(listed.basedOn).toEqual(['1.0.0']);
        expect([...listed.snippets]).toEqual([['B', { name: '20260302-0900-b', parts: new Map([['z', short('b1')], ['a', short('b2')]]) }]]);
        expect(listed.changed.size).toBe(0);
    });

    // M7.1-AC-05
    test('is everything in a first release, which builds on nothing', () => {
        const listed = toRelease([snippet('A', { one: 'a1' }), snippet('B', { one: 'b1' })], new ReleaseSet([]));

        expect(listed.basedOn).toEqual([]);
        expect([...listed.snippets.keys()]).toEqual(['A', 'B']);
    });

    // M7.1-AC-09
    test('is nothing when no snippet is new or changed', () => {
        const listed = toRelease([snippet('A', { one: 'a1', two: 'a2' })], first);

        expect(listed.snippets.size + listed.changed.size).toBe(0);
    });

    // M7.1-AC-06
    test('is in the order of the time stamps of the snippets, whatever the order of the files', () => {
        const older = snippet('Z', { p: 'zz' }, { name: '20260101-0900-older' });
        const newer = snippet('B', { p: 'bb' }, { name: '20260501-0900-newer' });

        expect([...toRelease([newer, older], new ReleaseSet([])).snippets.keys()]).toEqual(['Z', 'B']);
    });

    // M7.1-AC-19
    test('has a snippet that says why it changed under "changed", with all its parts and the reason', () => {
        const listed = toRelease([snippet('A', { one: 'xx', two: 'a2' }, { changed: '  The first part forgot the old rows  ' })], first);

        expect(listed.snippets.size).toBe(0);
        expect([...listed.changed]).toEqual([['A', { name: '20260302-0900-a', parts: new Map([['one', short('xx')], ['two', short('a2')]]), reason: 'The first part forgot the old rows' }]]);
    });

    // M7.7-AC-03
    test('has a snippet with another name and a reason under "changed", with its new name, also when no part differs', () => {
        const listed = toRelease([snippet('A', { one: 'a1', two: 'a2' }, { name: '20260101-0900-a', changed: 'It must run before the snippet B' })], first);

        expect(listed.snippets.size).toBe(0);
        expect([...listed.changed]).toEqual([['A', { name: '20260101-0900-a', parts: new Map([['one', short('a1')], ['two', short('a2')]]), reason: 'It must run before the snippet B' }]]);
    });

    // M7.1-AC-20
    test('leaves a "changed" without effect where it is', () => {
        const listed = toRelease([snippet('A', { one: 'a1', two: 'a2' }, { changed: 'why' }), snippet('B', { p: 'bb' }, { changed: 'why' })], first);

        expect(listed.changed.size).toBe(0);
        expect([...listed.snippets.keys()]).toEqual(['B']);
    });

    // M7.1-AC-04
    test('has a snippet about which two releases disagree that the new one builds on', () => {
        const lines = new ReleaseSet([
            release('1.0.0', [], { A: { one: 'a1' }, B: { one: 'b1' } }),
            release('1.0.1', ['1.0.0'], {}, { A: { one: 'a9' } }),
            release('1.1.0', ['1.0.0'], { C: { one: 'c1' } }),
        ]);

        const listed = toRelease([snippet('A', { one: 'a9' }), snippet('B', { one: 'b1' }), snippet('C', { one: 'c1' })], lines);

        expect(listed.basedOn).toEqual(['1.0.1', '1.1.0']);
        expect([...listed.snippets.keys()]).toEqual(['A']);
    });

    // M7.1-AC-03: a part that got another name is recorded with the new one
    test('has a released snippet again when a part got another name or the parts another order', () => {
        const renamed: GuardSnippet = { ...snippet('A', {}), parts: [{ name: 'one', formerNames: [], checksum: sum('a1') }, { name: 'second', formerNames: ['two'], checksum: sum('a2') }] };

        expect([...toRelease([renamed], first).snippets]).toEqual([['A', { name: '20260302-0900-a', parts: new Map([['one', short('a1')], ['second', short('a2')]]) }]]);
        expect([...toRelease([snippet('A', { two: 'a2', one: 'a1' })], first).snippets.keys()]).toEqual(['A']);
    });
});
