import { describe, expect, test } from 'vitest';
import type { PlanPart } from '@openbrod/migace-core';
import type { SnippetPart } from '@openbrod/migace-migql';
import { partsBefore, partsBehind, partsOfEdited, type SnippetOfTimeline } from '../src/names-timeline.js';

const RANGE = { start: { line: 0, character: 0 }, end: { line: 0, character: 1 } };
const compiled = (name: string, more: Partial<PlanPart> = {}): PlanPart => ({
    name, checksum: `v1:${name}`, verifyBefore: [], verifyAfter: [], steps: [{ sql: `-- ${name}`, outsideTransaction: false }], ...more,
});
const part = (name: string, more: Partial<PlanPart> = {}, phase: 'start' | 'finish' = 'start'): SnippetPart =>
    ({ name, range: RANGE, phase, compiled: compiled(name, { ...(phase === 'finish' ? { phase } : {}), ...more }) });
const broken = (name: string, phase: 'start' | 'finish' = 'start'): SnippetPart => ({ name, range: RANGE, phase, problem: `${name} is broken` });
const snippet = (name: string, parts: SnippetPart[], release?: string): SnippetOfTimeline => ({ uid: `uid-${name}`, name, release, parts });

const NONE_DONE = () => false;
const NO_RELEASES = { ha: false, done: NONE_DONE, builtOn: () => new Set<string>() };
const sql = (parts: ReturnType<typeof partsBefore>) => parts.map(each => ('skipped' in each.run ? `skipped: ${each.run.skipped}` : each.run.steps.map(step => step.sql).join(' + ')));

// M8.2-AC-01
describe('The parts that run before a snippet', () => {
    const a = snippet('20260101-a', [part('a1'), part('a2')]);
    const b = snippet('20260201-b', [part('b1')]);
    const c = snippet('20260301-c', [part('c1')]);

    test('are the parts of every snippet before it, in the order of the names of the snippets, whatever the order in which they are given', () => {
        expect(sql(partsBefore([c, b, a], c, NO_RELEASES))).toEqual(['-- a1', '-- a2', '-- b1']);
        expect(sql(partsBefore([c, a, b], a, NO_RELEASES))).toEqual([]);
    });

    test('each with the snippet and the name under which a later condition "ran" finds it, its condition, and the columns that a step takes away', () => {
        const first = snippet('20260101-a', [part('a1', { when: { sql: 'pg_temp.migace_has_rows(\'orders\')', text: 'orders has rows' }, steps: [{ sql: 'alter table orders drop column note', outsideTransaction: false, columns: ['orders.note'] }] })]);

        expect(partsBefore([first, c], c, NO_RELEASES).map(each => each.run)).toEqual([
            { steps: [{ sql: 'alter table orders drop column note', columns: ['orders.note'] }], when: 'pg_temp.migace_has_rows(\'orders\')', ran: { uid: 'uid-20260101-a', part: 'a1' } },
        ]);
    });

    // M7.21-AC-22
    test('a step of native SQL that reads a backslash the old way is run so in the database of an editor too', () => {
        const first = snippet('20260101-a', [part('a1', { steps: [{ sql: "update orders set note = 'a\\\\b'", outsideTransaction: false, strings: 'off' }] })]);

        expect(partsBefore([first, c], c, NO_RELEASES).map(each => each.run)).toEqual([
            { steps: [{ sql: "update orders set note = 'a\\\\b'", strings: 'off' }], ran: { uid: 'uid-20260101-a', part: 'a1' } },
        ]);
    });

    test('a part that is retired, a part that only stops a run, and a part that the baseline has as done run nothing', () => {
        const first = snippet('20260101-a', [part('retired', { retired: 'never again' }), part('stop', { stop: 'Do this by hand', steps: [] }), part('done'), part('renamed', { formerNames: ['old-name'] }), part('open')]);
        const done = (uid: string, names: string[]) => uid === 'uid-20260101-a' && (names.includes('done') || names.includes('old-name'));

        expect(sql(partsBefore([first, c], c, { ...NO_RELEASES, done }))).toEqual(['-- open']);
    });

    test('a part that could not be compiled stays in the list, with its reason: the run ends there', () => {
        const first = snippet('20260101-a', [part('a1'), broken('a2')]);

        expect(sql(partsBefore([first, c], c, NO_RELEASES))).toEqual(['-- a1', 'skipped: a2 is broken']);
        expect(partsBefore([first, c], c, NO_RELEASES).map(each => `${each.snippet}, part ${each.part}`)).toEqual(['20260101-a, part a1', '20260101-a, part a2']);
    });
});

// M8.2-AC-07
describe('With rolling upgrades, the parts that run before a snippet', () => {
    const inPhases = (name: string) => part(name, { steps: [{ sql: `-- ${name} at start`, outsideTransaction: false }, { sql: `-- ${name} at finish`, outsideTransaction: false, phase: 'finish' }] });
    const old = snippet('20260101-old', [part('o1'), part('o2', {}, 'finish')], '1.1.0');
    const older = snippet('20260115-older', [part('p1', {}, 'finish')], '1.0.0');
    const other = snippet('20260120-other', [part('x1')], '1.1.1');
    const a = snippet('20260201-a', [part('a1'), part('a2', {}, 'finish'), inPhases('a3')]);
    const b = snippet('20260301-b', [part('b1'), part('b2', {}, 'finish')]);
    const c = snippet('20260401-c', [part('c1')]);
    const builtOn = (release: string) => new Set(release === '1.1.0' ? ['1.0.0'] : release === '1.1.1' ? ['1.0.0'] : []);
    const HA = { ha: true, done: NONE_DONE, builtOn };

    test('are every part of the releases before, and of its own release what the phase start runs: a finish part has not run yet', () => {
        expect(sql(partsBefore([old, older, other, a, b, c], b, HA))).toEqual(['-- o1', '-- o2', '-- p1', '-- x1', '-- a1', '-- a3 at start']);
    });

    test('for a released snippet: the releases that its release builds on, and the snippets of its own release before it', () => {
        expect(sql(partsBefore([old, older, other, a, b, c], old, HA))).toEqual(['-- p1']);
        expect(sql(partsBefore([old, older, other, a, b, c], other, HA))).toEqual(['-- p1']);
    });

    test('a part in two phases counts as run only when its last step ran', () => {
        const runs = partsBefore([a, b], b, HA).map(each => each.run);

        expect(runs.map(run => ('steps' in run ? run.ran?.part : undefined))).toEqual(['a1', undefined]);
    });

    test('without rolling upgrades the phases and the releases mean nothing', () => {
        expect(sql(partsBefore([old, older, other, a, b, c], b, { ...HA, ha: false }))).toEqual(['-- o1', '-- o2', '-- p1', '-- x1', '-- a1', '-- a2', '-- a3 at start + -- a3 at finish']);
    });
});

// M8.2-AC-03, M8.2-AC-07
describe('The parts of the snippet that is edited', () => {
    test('run in their order, each with its index, and a part that runs nothing keeps its place', () => {
        const edited = snippet('20260301-b', [part('b1'), part('gone', { retired: 'x' }), broken('b3'), part('b4')]);

        const parts = partsOfEdited([edited], edited, NO_RELEASES);

        expect(sql(parts)).toEqual(['-- b1', '', 'skipped: b3 is broken', '-- b4']);
        expect(parts.map(each => each.index)).toEqual([0, 1, 2, 3]);
    });

    test('with rolling upgrades: its start parts, then what else runs before the phase finish, then its finish parts', () => {
        const inPhases = part('b3', { steps: [{ sql: '-- b3 at start', outsideTransaction: false }, { sql: '-- b3 at finish', outsideTransaction: false, phase: 'finish' }] });
        const a = snippet('20260201-a', [part('a1'), part('a2', {}, 'finish')]);
        const edited = snippet('20260301-b', [part('b1', {}, 'finish'), part('b2'), inPhases, broken('b4', 'finish')]);
        const c = snippet('20260401-c', [part('c1'), part('c2', {}, 'finish')]);
        const released = snippet('20260101-old', [part('o1', {}, 'finish')], '1.0.0');

        const parts = partsOfEdited([released, a, edited, c], edited, { ha: true, done: NONE_DONE, builtOn: () => new Set<string>() });

        expect(sql(parts)).toEqual(['-- b2', '-- b3 at start', '-- c1', '-- a2', '-- b1', '-- b3 at finish', 'skipped: b4 is broken']);
        // The names before a part are those before its first statement: for a part in two phases, before the phase start.
        expect(parts.map(each => each.index)).toEqual([1, 2, undefined, undefined, 0, undefined, 3]);
        expect(parts.map(each => `${each.snippet}, part ${each.part}`)[2]).toBe('20260401-c, part c1');
    });
});

// The owner, 24 December 2026: "changing snippet before can introduce error in the snippet after."
describe('The parts that run behind the snippet that is edited', () => {
    const a = snippet('20260201-a', [part('a1'), part('a2', {}, 'finish')]);
    const c = snippet('20260401-c', [part('c1'), part('c2', {}, 'finish')]);
    const d = snippet('20260501-d', [part('d1', { retired: 'x' }), part('d2')]);

    test('are the parts of every snippet behind it, in the order of the names of the snippets; a part that runs nothing is left out', () => {
        const edited = snippet('20260301-b', [part('b1')]);

        const parts = partsBehind([d, c, edited, a], edited, NO_RELEASES);

        expect(sql(parts)).toEqual(['-- c1', '-- c2', '-- d2']);
        expect(parts.map(each => `${each.snippet}, part ${each.part}`)).toEqual(['20260401-c, part c1', '20260401-c, part c2', '20260501-d, part d2']);
        expect(partsBehind([a, edited], edited, NO_RELEASES)).toEqual([]);
    });

    const HA = { ha: true, done: NONE_DONE, builtOn: () => new Set<string>() };

    test('with rolling upgrades, behind a snippet with a finish part: what the phase finish runs of the snippets behind it', () => {
        const edited = snippet('20260301-b', [part('b1'), part('b2', {}, 'finish')]);

        // The parts of the edited snippet end with its finish parts: the start of the others and the finish of those before it ran between.
        expect(sql(partsOfEdited([a, edited, c, d], edited, HA))).toEqual(['-- b1', '-- c1', '-- d2', '-- a2', '-- b2']);
        expect(sql(partsBehind([a, edited, c, d], edited, HA))).toEqual(['-- c2']);
    });

    test('with rolling upgrades, behind a snippet without a finish part: the rest of the phase start, then the whole phase finish', () => {
        const edited = snippet('20260301-b', [part('b1')]);

        expect(sql(partsOfEdited([a, edited, c, d], edited, HA))).toEqual(['-- b1']);
        expect(sql(partsBehind([a, edited, c, d], edited, HA))).toEqual(['-- c1', '-- d2', '-- a2', '-- c2']);
    });

    test('with rolling upgrades, the snippets of another release are not behind it', () => {
        const edited = snippet('20260301-b', [part('b1')]);
        const released = snippet('20260601-released', [part('r1')], '1.1.0');

        expect(sql(partsBehind([edited, released], edited, HA))).toEqual([]);
    });
});

