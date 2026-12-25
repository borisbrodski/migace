import * as fs from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, test } from 'vitest';
import * as api from '../../src/api.js';
import { ADMINISTRATOR_TEXTS, ADMINISTRATOR_TEXTS_IN_PHASES } from '../../src/constructs/administrator-texts.js';
import { administratorTextsSource, constructsOf } from '../../src/constructs/read-administrator-texts.js';

const CATALOGUE = fileURLToPath(new URL('../../constructs', import.meta.url));
const GENERATED = fileURLToPath(new URL('../../src/constructs/administrator-texts.ts', import.meta.url));

// M5.6-AC-11
describe('The text for administrators of a construct', () => {
    test.each(constructsOf(CATALOGUE))('%s has the section "For administrators" with two or three sentences', construct => {
        const text = ADMINISTRATOR_TEXTS[construct];

        expect(text, `constructs/${construct}/construct.md has no section "## For administrators"`).toBeDefined();
        expect(text).not.toMatch(/\n/);
        expect(text.match(/[.!?](?=\s|$)/g)?.length).toBeGreaterThanOrEqual(2);
        expect(text.match(/[.!?](?=\s|$)/g)?.length).toBeLessThanOrEqual(3);
    });
});

// M7.12-AC-05, M7.12-AC-07: an action that carries both phases does something else than its plain form
describe('The text for administrators of a construct in a rolling upgrade', () => {
    test('is the section "For administrators, in a rolling upgrade" of the constructs that are generated in another form there, and of no other', () => {
        expect(Object.keys(ADMINISTRATOR_TEXTS_IN_PHASES)).toEqual(['alter-table-add-constraint', 'alter-table-drop-column', 'column-rename', 'create-index']);
        for (const text of Object.values(ADMINISTRATOR_TEXTS_IN_PHASES)) {
            expect(text).not.toMatch(/\n/);
        }
        // An action that carries both phases says what each of them does.
        for (const construct of ['column-rename', 'alter-table-drop-column']) {
            expect(ADMINISTRATOR_TEXTS_IN_PHASES[construct]).toMatch(/^In the phase start/);
            expect(ADMINISTRATOR_TEXTS_IN_PHASES[construct]).toMatch(/In the phase finish/);
        }
        // M7.17-AC-15: an index is built while the application writes.
        for (const construct of ['create-index', 'alter-table-add-constraint']) {
            expect(ADMINISTRATOR_TEXTS_IN_PHASES[construct]).toMatch(/concurrently/);
        }
    });

    test('differs from the text of the plain form, which stays as it is', () => {
        for (const construct of Object.keys(ADMINISTRATOR_TEXTS_IN_PHASES)) {
            expect(ADMINISTRATOR_TEXTS_IN_PHASES[construct]).not.toBe(ADMINISTRATOR_TEXTS[construct]);
            expect(ADMINISTRATOR_TEXTS[construct]).not.toMatch(/^In the phase start/);
        }
    });
});

// M5.6-AC-13
describe('The texts for administrators in the code', () => {
    test('are generated from construct.md, so that mig make reads no file when it runs; the generated file is up to date', () => {
        const source = administratorTextsSource(CATALOGUE);
        if (process.env.GENERATOR_TEST === 'generate') {
            fs.writeFileSync(GENERATED, source);
        }

        expect(fs.readFileSync(GENERATED, 'utf8')).toBe(source);
        expect(source).not.toMatch(/from 'node:fs'/);
    });

    test('are found by the name of the construct, the lines of the section joined into one', () => {
        expect(Object.keys(ADMINISTRATOR_TEXTS)).toEqual(constructsOf(CATALOGUE));
        expect(ADMINISTRATOR_TEXTS['column-set-not-null']).toMatch(/^Makes the column mandatory/);
        expect(api.ADMINISTRATOR_TEXTS).toBe(ADMINISTRATOR_TEXTS);
    });
});
