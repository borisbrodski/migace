import { describe, expect, test } from 'vitest';
import type { Plan, PlanPart, PlanSnippet } from '@openbrod/migace-core';
import { repairedParts } from '../src/release-proof.js';

const part = (name: string, checksum = `v1:${name}`, more: Partial<PlanPart> = {}): PlanPart => ({ name, checksum, verifyBefore: [], verifyAfter: [], steps: [{ sql: `select '${name}'`, outsideTransaction: false }], ...more });
const snippet = (uid: string, parts: PlanPart[], more: Partial<PlanSnippet> = {}): PlanSnippet => ({ uid, name: `20260101-0900-${uid}`, slug: uid, parts, ...more });
const plan = (...snippets: PlanSnippet[]): Plan => ({ ledgerPrefix: 'mig_', snippets, install: [], objects: [], extensions: [], findings: [] });
const names = (released: Plan, now: Plan) => repairedParts(released, now).map(each => `${each.snippet.uid}.${each.part.name}`);

// M7.18-AC-08
describe('The parts of a release at which the proof plays a broken installation', () => {
    const released = plan(snippet('a', [part('one'), part('two'), part('three')]), snippet('b', [part('one')]));

    test('are none when the working tree has every part as it was released', () => {
        expect(names(released, plan(snippet('a', [part('one'), part('two'), part('three')]), snippet('b', [part('one')]), snippet('c', [part('new')])))).toEqual([]);
    });

    test('are a part with another text and the parts of its snippet behind it, and no part of another snippet', () => {
        expect(names(released, plan(snippet('a', [part('one'), part('two', 'v1:other'), part('three')]), snippet('b', [part('one')])))).toEqual(['a.two', 'a.three']);
    });

    test('are found under the name that a part has now, by its former names', () => {
        expect(names(released, plan(snippet('a', [part('one'), part('second', 'v1:other', { formerNames: ['two'] }), part('three')]), snippet('b', [part('one')])))).toEqual(['a.two', 'a.three']);
    });

    test('are a part that is retired now, and every part of a snippet that is retired now', () => {
        expect(names(released, plan(snippet('a', [part('one'), part('two'), part('three', 'v1:three', { retired: 'It failed' })]), snippet('b', [part('one')], { retired: 'No longer needed' }))))
            .toEqual(['a.three', 'b.one']);
    });

    test('are a part whose bounds, portions or checks changed, which its checksum does not show', () => {
        const bounded = plan(snippet('a', [part('one', 'v1:one', { expectRows: { min: 0, max: 2, text: '{ at-most: 2 }' } }), part('two')]));

        expect(names(bounded, plan(snippet('a', [part('one', 'v1:one', { expectRows: { min: 0, max: 50, text: '{ at-most: 50 }' } }), part('two')])))).toEqual(['a.one', 'a.two']);
        expect(names(bounded, plan(snippet('a', [part('one', 'v1:one', { expectRows: { min: 0, max: 2, text: '{ at-most: 2 }' }, verifyAfter: [{ sql: 'true', text: 'true' }] }), part('two')])))).toEqual(['a.one', 'a.two']);
        // The same bounds in another spelling are the same bounds.
        expect(names(bounded, plan(snippet('a', [part('one', 'v1:one', { expectRows: { min: 0, max: 2, text: '0..2' } }), part('two')])))).toEqual([]);
    });

    test('are the released part that follows a part which was added, and not the parts before the added one', () => {
        expect(names(released, plan(snippet('a', [part('one'), part('two'), part('prepare'), part('three')]), snippet('b', [part('one')])))).toEqual(['a.three']);
        expect(names(released, plan(snippet('a', [part('one'), part('two'), part('three'), part('afterwards')]), snippet('b', [part('one')])))).toEqual([]);
    });

    test('are no part that the release had retired already, and no part of a snippet that it had retired or that the working tree does not have', () => {
        const old = plan(snippet('a', [part('one', 'v1:one', { retired: 'Long ago' }), part('two')]), snippet('b', [part('one')], { retired: 'Long ago' }), snippet('c', [part('one')]));

        expect(names(old, plan(snippet('a', [part('one', 'v1:other', { retired: 'Long ago' }), part('two', 'v1:other')]), snippet('b', [part('one', 'v1:other')], { retired: 'Long ago' })))).toEqual(['a.two']);
        // A part that was retired in the release and is retired still is no repair, and neither is what stands behind it.
        expect(names(old, plan(snippet('a', [part('one', 'v1:one', { retired: 'Long ago' }), part('two')]), snippet('b', [part('one')], { retired: 'Long ago' }), snippet('c', [part('one')])))).toEqual([]);
    });
});
