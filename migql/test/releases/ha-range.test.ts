import { describe, expect, test } from 'vitest';
import { haRange, snippetsUpTo } from '../../src/releases/ha-range.js';
import type { ReleaseFile } from '../../src/releases/release-file.js';

const entry = (name: string) => ({ name, parts: new Map([['part', 'v1:9f3e21ab77c0']]) });

/** A release with one snippet of its own, named after it. */
const release = (name: string, basedOn: string[], haRelevant?: boolean, more: Partial<ReleaseFile> = {}): ReleaseFile => ({
    release: name, date: '2026-03-20', basedOn, snippets: new Map([[`uid-${name}`, entry(`snippet-${name}`)]]), changed: new Map(),
    ...(haRelevant === undefined ? {} : { haRelevant }), ...more,
});

const names = (files: ReleaseFile[]) => files.map(file => file.release);

// M7.9 choice 1
describe('The range of the releases of a rolling upgrade', () => {
    test('is the releases with ha-relevant: true from the HA baseline to the newest one, each after those it builds on', () => {
        const files = [release('1.0.0', [], true), release('1.1.0', ['1.0.0'], true), release('1.2.0', ['1.1.0'], true), release('1.3.0', ['1.2.0'], true)];

        expect(names(haRange(files, '1.1.0').releases)).toEqual(['1.1.0', '1.2.0', '1.3.0']);
        expect(names(haRange(files, '1.3.0').releases)).toEqual(['1.3.0']);
        expect(haRange(files, '1.1.0').undecided).toEqual([]);
    });

    test('has the order of the releases, not that of their names', () => {
        const files = [release('10.0', ['9.0'], true), release('9.0', ['8.0'], true), release('8.0', [], true)];

        expect(names(haRange(files, '8.0').releases)).toEqual(['8.0', '9.0', '10.0']);
    });

    test('leaves out a release that is not relevant: no instance of it runs when an upgrade starts', () => {
        const files = [release('1.0.0', [], true), release('1.1.0-rc1', ['1.0.0'], false), release('1.1.0', ['1.1.0-rc1'], true)];

        expect(names(haRange(files, '1.0.0').releases)).toEqual(['1.0.0', '1.1.0']);
    });

    // M7.9-AC-03
    test('names the releases from the HA baseline on whose file does not say whether they are relevant; a release before the HA baseline need not say it', () => {
        const files = [release('0.9.0', []), release('1.0.0', ['0.9.0'], true), release('1.1.0', ['1.0.0']), release('1.2.0', ['1.1.0'], true), release('1.3.0', ['1.2.0'])];

        const range = haRange(files, '1.0.0');

        expect(names(range.releases)).toEqual(['1.0.0', '1.2.0']);
        expect(range.undecided).toEqual(['1.1.0', '1.3.0']);
    });

    test('follows every line of releases that builds on the HA baseline, and no other', () => {
        const files = [
            release('1.0.0', [], true), release('1.0.1', ['1.0.0'], true), release('1.1.0', ['1.0.0'], true), release('1.2.0', ['1.0.1', '1.1.0'], true),
            release('0.9.1', [], true),
        ];

        expect(names(haRange(files, '1.0.0').releases)).toEqual(['1.0.0', '1.0.1', '1.1.0', '1.2.0']);
        // A release of another line is not after the HA baseline, although its file is there.
        expect(names(haRange(files, '1.1.0').releases)).toEqual(['1.1.0', '1.2.0']);
    });

    test('is empty for a release that has no file', () => {
        expect(haRange([release('1.0.0', [], true)], '2.0.0')).toEqual({ releases: [], undecided: [] });
    });
});

// M7.9 choice 2
describe('The snippets of the releases up to a release', () => {
    const files = [
        release('1.0.0', []), release('1.0.1', ['1.0.0']), release('1.1.0', ['1.0.0'], undefined, { changed: new Map([['uid-1.0.0', { ...entry('snippet-1.0.0'), reason: 'a correction' }]]) }),
        release('1.2.0', ['1.0.1', '1.1.0']),
    ];

    test('are its own and those of every release it builds on, directly or through others', () => {
        expect([...snippetsUpTo(files, '1.0.0')]).toEqual(['uid-1.0.0']);
        expect([...snippetsUpTo(files, '1.1.0')].sort()).toEqual(['uid-1.0.0', 'uid-1.1.0']);
        expect([...snippetsUpTo(files, '1.2.0')].sort()).toEqual(['uid-1.0.0', 'uid-1.0.1', 'uid-1.1.0', 'uid-1.2.0']);
    });

    test('are none for a release without a file', () => {
        expect(snippetsUpTo(files, '3.0.0').size).toBe(0);
    });
});
