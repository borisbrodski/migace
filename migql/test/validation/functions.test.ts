import * as fs from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, test } from 'vitest';
import { MigqlGrammar } from '../../src/generated/grammar.js';
import { ALIASES, aliasesOf, FUNCTIONS, mainFunction } from '../../src/functions.js';
import { generatedFunction } from '../../generators/postgresql/expressions.js';
import { QUESTIONS } from '../../src/questions.js';
import { AstUtils, GrammarAST } from 'langium';
import { createMigql, error, lines } from '../support.js';

const { parseMarked } = createMigql();

function part(...body: string[]): string {
    return lines('migration: 20260302-0900-x', 'parts:', '  - p:', ...body.map(line => '      ' + line));
}

// M3-AC-06, M3-AC-07
describe('Validation: functions', () => {
    test('the functions of the list are accepted, in any case', async () => {
        const calls = "upper(a), LOWER(a), trim(a), substring(a, 1, 3), length(a), coalesce(a, 'x'), days(3)";
        const parsed = await parseMarked(part(
            'do: |', `  insert into t (a, b, c, d, e, f, g) select ${calls} from u`,
            'when: (select count(*) from t) > 0 and (select max(id) from t) > (select min(id) + sum(n) from t)',
        ));

        expect(parsed).toHaveNoIssues();
    });

    test('a function that is not on the list is an error that names it and points to the list', async () => {
        const parsed = await parseMarked(part('do: update t set a = <<{|now|}>>(), b = upper(<<{|md5|}>>(c))'));

        const list = 'coalesce, count, days, length, lower, max, min, substring, sum, trim, upper';
        // M7.5-AC-10: the message names the main functions; the aliases are in the note.
        expect(parsed).toHaveDocumentIssues([
            error(`Unknown function "now". A snippet may call: ${list}. They are described on the page Statements of the manual, under Values and expressions. Anything else belongs in a native part.`, 0),
            error(`Unknown function "md5". A snippet may call: ${list}. They are described on the page Statements of the manual, under Values and expressions. Anything else belongs in a native part.`, 1),
        ]);
    });

    test('every function of the list has a description', () => {
        expect(Object.keys(FUNCTIONS).sort()).toEqual(['coalesce', 'count', 'days', 'length', 'lower', 'max', 'min', 'substring', 'sum', 'trim', 'upper']);
        expect(Object.values(FUNCTIONS).every(description => description.length > 10)).toBe(true);
    });
});

describe('Aliases of functions', () => {
    // M7.5-AC-10
    test('are the names that authors know from other databases', () => {
        expect(ALIASES).toEqual({ len: 'length', char_length: 'length', substr: 'substring', nvl: 'coalesce', ifnull: 'coalesce', ucase: 'upper', lcase: 'lower' });
        expect(aliasesOf('length')).toEqual(['len', 'char_length']);
        expect(aliasesOf('trim')).toEqual([]);
    });

    // M7.5-AC-09
    test('stand for their main function, in any case of letters', () => {
        expect(mainFunction('NVL')).toBe('coalesce');
        expect(mainFunction('Coalesce')).toBe('coalesce');
        expect(mainFunction('md5')).toBeUndefined();
        // Names of every object have these, too.
        expect(mainFunction('toString')).toBeUndefined();
        expect(mainFunction('constructor')).toBeUndefined();
    });

    // M7.5-AC-09
    test('are accepted where their main function is', async () => {
        const calls = "len(a), CHAR_LENGTH(a), substr(a, 1, 3), nvl(a, 'x'), ifnull(a, 'x'), ucase(a), Lcase(a)";

        expect(await parseMarked(part('do: |', `  insert into t (a, b, c, d, e, f, g) select ${calls} from u`))).toHaveNoIssues();
    });

    // M7.5-AC-11
    test('never collide with a function, a key word, or a word of the part API', () => {
        const keywords = new Set(AstUtils.streamAllContents(MigqlGrammar()).filter(GrammarAST.isKeyword).map(keyword => keyword.value.toLowerCase().replace(/:$/, '')));
        const questionWords = new Set(QUESTIONS.flatMap(question => question.form.split(/[^a-z_]+/)));

        for (const [alias, main] of Object.entries(ALIASES)) {
            expect(alias, alias).toMatch(/^[a-z_]+$/);
            expect(main in FUNCTIONS, `${alias} stands for the function ${main}`).toBe(true);
            expect(alias in FUNCTIONS, `${alias} is a function`).toBe(false);
            expect(keywords.has(alias), `${alias} is a key word`).toBe(false);
            expect(questionWords.has(alias), `${alias} is a word of the part API`).toBe(false);
        }
        expect(keywords.has('exists') && keywords.has('cast') && questionWords.has('nullable')).toBe(true);
    });

    // M7.7-AC-10
    test('have, for PostgreSQL, the function that they generate: their own name where PostgreSQL has it, else the main function', () => {
        expect(Object.fromEntries(Object.keys(ALIASES).map(alias => [alias, generatedFunction(alias)]))).toEqual({
            len: 'length', char_length: 'char_length', substr: 'substr', nvl: 'coalesce', ifnull: 'coalesce', ucase: 'upper', lcase: 'lower' });
        expect(generatedFunction('LENGTH')).toBe('length');
        expect(generatedFunction('md5')).toBeUndefined();
    });

    // M7.7-AC-10
    test('the note Functions says for every alias what it generates on PostgreSQL', () => {
        const note = fs.readFileSync(fileURLToPath(new URL('../../../MIG-Ace-vault/migql/functions.md', import.meta.url)), 'utf8');

        for (const alias of Object.keys(ALIASES)) {
            expect(note, alias).toContain(`| \`${alias}\` | \`${ALIASES[alias]}\` | \`${generatedFunction(alias)}\` |`);
        }
    });
});
