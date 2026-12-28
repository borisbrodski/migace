import { describe, expect, test } from 'vitest';
import { partsOfSnippet } from '../../generators/postgresql/plan.js';
import { loadSnippetTexts } from '../../src/project.js';

const UID = 'uid: 01JG0000000000000000000001';

async function partsOf(lines: string[], options: { ha?: boolean, nativeStrings?: 'on' | 'off' } = {}) {
    const project = await loadSnippetTexts([['migration: 20260302-0900-ship-by', UID, 'parts:', ...lines, ''].join('\n')]);
    return partsOfSnippet(project.snippets[0], project.problems, options);
}

// M8.2-AC-03, M8.2-AC-05, M8.2-AC-06
describe('The parts of one snippet, each compiled on its own', () => {
    test('a part gives the statements that a plan has for it, with its place in the file', async () => {
        const { uid, name, parts } = await partsOf(['  - add-ship-by:', '      do: alter table orders add column ship_by date', '  - fill:', '      do: update orders set ship_by = placed_on']);

        expect(uid).toBe('01JG0000000000000000000001');
        expect(name).toBe('20260302-0900-ship-by');
        expect(parts.map(part => [part.name, part.compiled?.steps.map(step => step.sql), part.problem])).toEqual([
            ['add-ship-by', ['alter table orders add column ship_by date'], undefined],
            ['fill', ['update orders set ship_by = placed_on'], undefined],
        ]);
        expect(parts.map(part => part.range)).toEqual([
            { start: { line: 3, character: 2 }, end: { line: 4, character: 52 } },
            { start: { line: 5, character: 2 }, end: { line: 6, character: 47 } },
        ]);
    });

    // M7.21-AC-22: the database of an editor reads native SQL as the project says, like a run.
    test('in a project that reads a backslash the old way, a native part says so in its step, and a part of MigQL does not', async () => {
        const lines = ['  - native:', '      native:', "        postgresql: update orders set note = 'a\\\\b'", '  - plain:', "      do: update orders set note = 'c'"];

        expect((await partsOf(lines, { nativeStrings: 'off' })).parts.map(part => part.compiled?.steps.map(step => step.strings))).toEqual([['off'], [undefined]]);
        expect((await partsOf(lines)).parts.map(part => part.compiled?.steps.map(step => step.strings))).toEqual([[undefined], [undefined]]);
    });

    // M7.21-AC-23: the reader of the build knows the standard way alone.
    test('in such a project, a text that only the old way can read stops the part with the message of PostgreSQL and the way to write it', async () => {
        const lines = ['  - native:', '      native:', "        postgresql: update orders set note = 'it\\'s'"];

        expect((await partsOf(lines, { nativeStrings: 'off' })).parts[0].problem).toBe('PostgreSQL cannot read the native SQL: syntax error at or near "s"'
            + '. The build reads a backslash in an ordinary text the standard way, also in a project with postgresql.native-sql.standard-conforming-strings: off. '
            + 'Write a text with a backslash with an E before it, which both ways read the same. See https://migace.openbrod.org/docs/native-sql#a-backslash-in-a-text');
        expect((await partsOf(lines)).parts[0].problem).toBe('PostgreSQL cannot read the native SQL: syntax error at or near "s"');
    });

    test('a part that cannot be compiled says why, and the parts around it are compiled all the same', async () => {
        const { parts } = await partsOf([
            '  - first:', '      do: alter table orders add column ship_by date',
            '  - open:', '      todo: Choose the day', '      do: update orders set ship_by = placed_on',
            '  - last:', '      do: alter table orders drop column note',
        ]);

        expect(parts.map(part => [part.name, part.compiled !== undefined, part.problem])).toEqual([
            ['first', true, undefined], ['open', false, 'a todo is left: Choose the day'], ['last', true, undefined],
        ]);
    });

    test('a part with an error of the checks is not compiled: what a broken text would give says nothing', async () => {
        const { parts } = await partsOf([
            '  - first:', '      do: alter table orders add column ship_by date',
            '  - broken:', '      do: update orders set ship_by = = placed_on',
            '  - last:', '      do: alter table orders drop column note',
        ]);

        expect(parts.map(part => [part.name, part.compiled !== undefined, part.problem])).toEqual([
            ['first', true, undefined], ['broken', false, 'the part has an error'], ['last', true, undefined],
        ]);
    });

    test('an error in another snippet of the project is no error of this one', async () => {
        const project = await loadSnippetTexts([
            ['migration: 20260301-0900-other', 'uid: 01JG0000000000000000000002', 'parts:', '  - first:', '      do: update orders set ship_by = = placed_on', ''].join('\n'),
            ['migration: 20260302-0900-ship-by', UID, 'parts:', '  - first:', '      do: alter table orders add column ship_by date', ''].join('\n'),
        ]);

        const [other, own] = await Promise.all(project.snippets.map(each => partsOfSnippet(each, project.problems)));

        expect(other.parts.map(part => part.problem)).toEqual(['the part has an error']);
        expect(own.parts.map(part => part.problem)).toEqual([undefined]);
    });

    test('a native part for another database is not for PostgreSQL', async () => {
        const { parts } = await partsOf(['  - tune:', '      native:', '        oracle: alter table orders move online', '  - both:', '      native:', '        oracle: select 1 from dual', '        postgresql: select 1']);

        expect(parts.map(part => [part.compiled?.steps[0].sql, part.problem])).toEqual([
            [undefined, 'The part "tune" has native SQL for oracle, but none for postgresql.'], ['select 1', undefined],
        ]);
    });

    test('with rolling upgrades a part knows its phase, and without them it has none', async () => {
        const lines = ['  - drop-note:', '      phase: finish', '      do: alter table orders drop column note', '  - add:', '      do: alter table orders add column ship_by date'];

        expect((await partsOf(lines, { ha: true })).parts.map(part => [part.phase, part.compiled?.phase])).toEqual([['finish', 'finish'], ['start', undefined]]);
        expect((await partsOf(lines)).parts.map(part => [part.phase, part.compiled?.phase])).toEqual([['start', undefined], ['start', undefined]]);
    });

    test('a part that is not compiled knows its phase all the same', async () => {
        const { parts } = await partsOf(['  - open:', '      phase: finish', '      todo: Choose', '      do: alter table orders drop column note'], { ha: true });

        expect(parts.map(part => [part.phase, part.problem])).toEqual([['finish', 'a todo is left: Choose']]);
    });

    test('a snippet without a uid and without parts', async () => {
        const project = await loadSnippetTexts(['migration: 20260302-0900-empty\n']);

        expect(await partsOfSnippet(project.snippets[0], project.problems)).toEqual({ uid: undefined, name: '20260302-0900-empty', parts: [] });
    });
});
