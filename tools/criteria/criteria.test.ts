import { fileURLToPath } from 'node:url';
import { describe, expect, test } from 'vitest';
// @ts-expect-error: a module of the tools, written in JavaScript
import { criteriaOf, doneSpecs, isTest, namedIn, NOT_BY_A_TEST, rangesIn, testsWithRanges, unnamedCriteria } from './criteria.mjs';

const root = fileURLToPath(new URL('../..', import.meta.url));

describe('The check of the criteria', () => {
    test('takes the specs whose status in the list of specs starts with done', () => {
        const readme = [
            '| Spec | Status |', '|---|---|',
            '| [M1 Parser](m1-parser.md) | done except `upsert` |',
            '| [M2 Model](m2-model.md) | done |',
            '| [M3 Draft](m3-draft.md) | built from a draft |',
            '| [M4 Next](m4-next.md) | open; next |',
        ].join('\n');

        expect(doneSpecs(readme)).toEqual(['m1-parser.md', 'm2-model.md']);
    });

    test('reads the criteria of a spec where they are defined, in bold', () => {
        const spec = '- **M98-AC-01** A table.\n- **M98-AC-02** A column, as M98-AC-01 says.\n\nSee M97-AC-04.';

        expect(criteriaOf(spec)).toEqual(['M98-AC-01', 'M98-AC-02']);
    });

    // The specs of a review give a criterion its title inside the bold: before 30 December 2026 none of them was read.
    test('reads a criterion whose title stands in the bold with it, and no bold text that only names one', () => {
        const spec = '- **M98-AC-01 The build finds the grammars.** From the sources it fits.\n- **M98-AC-02** A column.\n\n**See M97-AC-04 for this.** And **M98-AC-03\nbroken** over two lines.';

        expect(criteriaOf(spec)).toEqual(['M98-AC-01', 'M98-AC-02']);
    });

    // A correction that a later spec makes to an earlier milestone has a C before its number: M7.9-AC-C1.
    test('reads a correction as a criterion, in a spec and in a test', () => {
        expect(criteriaOf('- **M98-AC-C1** A correction.\n- **M98-AC-01** A table.')).toEqual(['M98-AC-C1', 'M98-AC-01']);
        expect([...namedIn('// M98-AC-C1, M98-AC-C12\ntest("x")')].sort()).toEqual(['M98-AC-C1', 'M98-AC-C12']);
        expect(namedIn('// M98-AC-C12').has('M98-AC-C1')).toBe(false);
    });

    test('finds a criterion that a test names, and not one whose number only starts the same', () => {
        const named = namedIn('// M99.1-AC-24, M99.1-AC-3\ntest("x")');

        expect([...named].sort()).toEqual(['M99.1-AC-24', 'M99.1-AC-3']);
        expect(named.has('M99.1-AC-2')).toBe(false);
    });

    test('reads the tests of every language of the repository: TypeScript, Java and Kotlin', () => {
        expect(['runner.test.ts', 'alone.test.mjs', 'ScriptTest.java', 'ToolTest.kt'].map(isTest)).toEqual([true, true, true, true]);
        expect(['runner.ts', 'Script.java', 'Tool.kt', 'Shop.kt', 'latest.txt'].map(isTest)).toEqual([false, false, false, false, false]);
    });

    // M4.8-AC-08
    test('finds no test that names a range of criteria instead of each one', () => {
        const to = ' to ';
        expect(rangesIn(`// M99.1-AC-24${to}M99.1-AC-33\n// M99.1-AC-37${to}40\n// M99.1-AC-3, M99.1-AC-4`))
            .toEqual([`M99.1-AC-24${to}M99.1-AC-33`, `M99.1-AC-37${to}40`]);
        expect(testsWithRanges(root)).toEqual([]);
    });

    // M4.8-AC-09
    test('finds no criterion of a done spec that no test names and that the list by hand does not explain', () => {
        expect(unnamedCriteria(root)).toEqual([]);
    });

    // M4.8-AC-09
    test('lists by hand only criteria that exist, that no test names, and each with a reason', () => {
        const { all, named } = unnamedCriteria.inputs(root);

        const wrong = Object.entries(NOT_BY_A_TEST as Record<string, string>)
            .filter(([id, reason]) => !all.includes(id) || named.has(id) || reason.trim().length < 10)
            .map(([id]) => id);

        expect(wrong).toEqual([]);
    });
});
