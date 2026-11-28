import * as fs from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, test } from 'vitest';
import { generateSteps } from '../../generators/postgresql/index.js';
import { partsOf } from '../../src/model/snippet.js';
import { knownType, TYPES } from '../../src/types.js';
import { createMigql, error, lines } from '../support.js';

const { parse, parseMarked } = createMigql();

/** Every name of the list: the names of standard SQL and their aliases. */
const ALL_NAMES = Object.entries(TYPES).flatMap(([name, type]) => [name, ...type.aliases].map(written => ({ written, postgresql: type.postgresql })));

async function sqlOf(...body: string[]): Promise<string> {
    const document = await parse(lines('migration: 20260302-0900-x', 'parts:', '  - p:', ...body.map(line => '      ' + line)));
    expect(document).toHaveNoErrors();
    return generateSteps(partsOf(document.parseResult.value)[0]).map(step => step.sql).join('\n');
}

// M3.1-AC-07, M3.1-AC-08, M4.4-AC-42
describe('Types that MigQL knows', () => {
    test('the list in the vault is the list of the code, with the aliases and the form of PostgreSQL', () => {
        const note = fs.readFileSync(fileURLToPath(new URL('../../../MIG-Ace-vault/migql/types.md', import.meta.url)), 'utf8');
        const listed = [...note.matchAll(/^\| `([a-z ]+)` \| ([^|]*) \| [^|]+ \| `([a-z ]+)` \|$/gm)]
            .map(row => [row[1], [...row[2].matchAll(/`([a-z0-9]+)`/g)].map(alias => alias[1]), row[3]]);

        expect(listed).toEqual(Object.entries(TYPES).map(([name, type]) => [name, type.aliases, type.postgresql]));
    });

    test('a type of the list is found whatever its case, by its name or by an alias', () => {
        expect(knownType('VARCHAR')).toBe('varchar');
        expect(knownType('Character Varying')).toBe('varchar');
        expect(knownType('Integer')).toBe('integer');
        expect(knownType('timestamptz')).toBe('timestamptz');
        expect(knownType('timestamp with time zone')).toBe('timestamptz');
        expect(knownType('double precision')).toBe('double precision');
    });

    test('any other name is a type of the schema', () => {
        expect(knownType('Mood')).toBeUndefined();
        expect(knownType('loyalty_level')).toBeUndefined();
    });

    test('the names of standard SQL of several words are on the list, and the short names stay as aliases', () => {
        expect(Object.keys(TYPES)).toEqual(expect.arrayContaining(['double precision', 'timestamp with time zone', 'timestamp without time zone',
            'time with time zone', 'time without time zone', 'character varying']));
        expect(ALL_NAMES.map(name => name.written)).toEqual(expect.arrayContaining(['varchar', 'timestamp', 'timestamptz', 'time', 'timetz']));
    });
});

// M4.4-AC-42
describe('A type of several words', () => {
    test.each(ALL_NAMES)('$written is a type under do, written as $postgresql', async ({ written, postgresql }) => {
        expect(await sqlOf(`do: alter table customer add column c ${written}`)).toBe(`alter table customer add column c ${postgresql}`);
    });

    test.each([
        ['timestamp(6) with time zone', 'timestamptz(6)'],
        ['timestamp(3) without time zone', 'timestamp(3)'],
        ['time(0) with time zone', 'timetz(0)'],
        ['character varying(40)', 'varchar(40)'],
        ['character(3)', 'char(3)'],
        ['CHARACTER VARYING(40)', 'varchar(40)'],
    ])('with a number in its place: %s is written as %s', async (written, postgresql) => {
        expect(await sqlOf(`do: alter table customer add column c ${written}`)).toBe(`alter table customer add column c ${postgresql}`);
    });

    test('in a table, a cast and a change of type', async () => {
        expect(await sqlOf('do: create table t (a timestamp with time zone not null, b double precision)'))
            .toBe('create table t (\n    a timestamptz not null,\n    b double precision\n)');
        expect(await sqlOf('do: update t set a = cast(b as character varying(20))')).toBe('update t set a = cast(b as varchar(20))');
        expect(await sqlOf('do: alter table t alter column a type time without time zone')).toBe('alter table t alter column a type time');
    });

    test('a time zone belongs to time and timestamp only', async () => {
        const parsed = await parseMarked(lines('migration: 20260302-0900-x', 'parts:', '  - p:', '      do: alter table t add column c <<{|integer with time zone|}>>'));

        expect(parsed).toHaveDocumentIssues([error('Only time and timestamp have a time zone: "integer with time zone".', 0)]);
    });
});

// M4.4-AC-43
describe('Every type of the list as the parameter type of an action', () => {
    test.each(ALL_NAMES)('$written, on one line', async ({ written }) => {
        expect(await sqlOf(`column-ensure: { table: customer, column: c, type: ${written} }`)).toContain(`add column c ${TYPES[Object.keys(TYPES).find(name => name === written || TYPES[name].aliases.includes(written))!].postgresql}`);
    });

    test('with a number in its place, in the block form', async () => {
        expect(await sqlOf('column-ensure:', '  table: customer', '  column: seen_at', '  type: timestamp(6) with time zone')).toContain('add column seen_at timestamptz(6)');
    });
});
