import * as fs from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, test } from 'vitest';
import * as api from '../../src/api.js';
import { ADMINISTRATOR_TEXTS } from '../../src/constructs/administrator-texts.js';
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
