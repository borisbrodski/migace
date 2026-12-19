import * as path from 'node:path';
import { describe, expect, test } from 'vitest';
import { chosenSpellings, inSpelling } from '../../generators/postgresql/spellings.js';
import { loadProject } from '../../src/project.js';
import { folderWith } from '../plan/project-folder.js';
import { lines } from '../support.js';

const snippet = (name: string, uid: string, ...statements: string[]) =>
    lines(`migration: ${name}`, `uid: ${uid}`, 'parts:', ...statements.flatMap((statement, index) => [`  - p${index}:`, `      do: ${statement}`]));

async function chosen(files: Record<string, string>): Promise<Record<string, string>> {
    const folder = folderWith(files);
    const project = await loadProject(path.join(folder, 'migrations'), { archive: path.join(folder, 'archive') });
    expect(project.problems.filter(each => each.severity === 'error')).toEqual([]);
    return Object.fromEntries(chosenSpellings(project.snippets));
}

// M7.7-AC-12, M7.7-AC-13, M7.7-AC-14
describe('The spelling of a function that a project uses most', () => {
    test('is the alias that the snippets write more often than the main name', async () => {
        expect(await chosen({
            'migrations/20260302-0900-a.migql.yaml': snippet('20260302-0900-a', 'A', 'update t set a = nvl(b, 1)', 'update t set a = NVL(c, nvl(d, 2))', 'update t set a = coalesce(b, 1)'),
        })).toEqual({ coalesce: 'nvl' });
    });

    test('counts a name in any case of letters as the same spelling', async () => {
        expect(await chosen({
            'migrations/20260302-0900-a.migql.yaml': snippet('20260302-0900-a', 'A', 'update t set a = NVL(b, 1)', 'update t set a = Nvl(b, 2)', 'update t set a = COALESCE(b, 1)'),
        })).toEqual({ coalesce: 'nvl' });
    });

    test('is the main name without a use, and with a tie between the two most used', async () => {
        expect(await chosen({ 'migrations/20260302-0900-a.migql.yaml': snippet('20260302-0900-a', 'A', 'update t set a = 1') })).toEqual({});
        expect(await chosen({ 'migrations/20260302-0900-a.migql.yaml': snippet('20260302-0900-a', 'A', 'update t set a = nvl(b, 1)', 'update t set a = coalesce(b, 1)') })).toEqual({});
        expect(await chosen({
            'migrations/20260302-0900-a.migql.yaml': snippet('20260302-0900-a', 'A', 'update t set a = nvl(b, 1)', 'update t set a = nvl(b, 2)', 'update t set a = ifnull(b, 1)',
                'update t set a = ifnull(b, 2)', 'update t set a = coalesce(b, 1)'),
        })).toEqual({});
    });

    test('counts the snippets of the archive too, and every snippet file', async () => {
        expect(await chosen({
            'migrations/20260302-0900-a.migql.yaml': snippet('20260302-0900-a', 'A', 'update t set a = upper(b)', 'update t set a = ucase(b)'),
            'archive/2025/20250302-0900-old.migql.yaml': snippet('20250302-0900-old', 'O', 'update t set a = ucase(b)', 'update t set a = lcase(b)'),
        })).toEqual({ upper: 'ucase', lower: 'lcase' });
    });

    test('is never an alias that generates another function than the main name: such a choice is not free', async () => {
        expect(await chosen({
            'migrations/20260302-0900-a.migql.yaml': snippet('20260302-0900-a', 'A', 'update t set a = substr(b, 1, 2)', 'update t set a = substr(b, 2, 2)', 'update t set a = char_length(b)',
                'update t set a = char_length(c)', 'update t set a = len(c)'),
        })).toEqual({ length: 'len' });
    });

    test('is the same whatever the order of the files', async () => {
        const one = snippet('20260302-0900-a', 'A', 'update t set a = nvl(b, 1)', 'update t set a = nvl(b, 2)');
        const two = snippet('20260303-0900-b', 'B', 'update t set a = coalesce(b, 1)');

        expect(await chosen({ 'migrations/20260302-0900-a.migql.yaml': one, 'migrations/20260303-0900-b.migql.yaml': two }))
            .toEqual(await chosen({ 'migrations/20260303-0900-b.migql.yaml': two, 'migrations/20260302-0900-a.migql.yaml': one }));
    });
});

// M7.7-AC-12
describe('A text of MigQL in the spelling of the project', () => {
    const NVL = new Map([['coalesce', 'nvl'], ['length', 'len']]);

    test('calls a function by the chosen spelling, whatever its case of letters was', () => {
        expect(inSpelling('(COALESCE(total, 0) >= length(note))', NVL)).toBe('(nvl(total, 0) >= len(note))');
        expect(inSpelling('coalesce (a, Coalesce(b, 1))', NVL)).toBe('nvl (a, nvl(b, 1))');
    });

    test('leaves everything else: other functions, names without a parenthesis, names in quotes, and texts', () => {
        const text = `upper(coalesce) || 'coalesce(a, 1)' || "coalesce"(x) || 'it''s length(a)' || recoalesce(a) || char_length(a) || substr(a, 1, 2)`;

        expect(inSpelling(text, NVL)).toBe(text);
    });

    test('without a chosen spelling the text stays as it is', () => {
        expect(inSpelling('(COALESCE(total, 0) >= 0)', new Map())).toBe('(COALESCE(total, 0) >= 0)');
    });
});
