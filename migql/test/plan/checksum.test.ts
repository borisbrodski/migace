import * as fs from 'node:fs';
import * as path from 'node:path';
import { fileURLToPath } from 'node:url';
import fc from 'fast-check';
import { describe, expect, test } from 'vitest';
import { partChecksums } from '../../src/checksum/checksum.js';
import { createMigql, lines } from '../support.js';

const { services } = createMigql();

// M4.1-AC-40: the rule takes the tokens of the lexer, not the syntax tree and not the generated SQL.
function checksums(text: string): Record<string, string> {
    return Object.fromEntries(partChecksums(services.migql.parser.Lexer.tokenize(text).tokens));
}

function checksum(...body: string[]): string {
    return checksums(lines('migration: 20260302-0900-x', 'parts:', '  - p:', ...body.map(line => '      ' + line))).p;
}

const UPDATE = ['do: |', "  update orders o set status = upper(trim(o.status)) where o.id > 10 and o.status <> 'x  y'"];

// M4.1-AC-06
describe('Checksum of a part, rule v1', () => {
    test('is written with the version of its rule', () => {
        expect(checksum(...UPDATE)).toMatch(/^v1:[0-9a-f]{64}$/);
    });

    test('every part of a snippet has its own', () => {
        const all = checksums(lines('migration: 20260302-0900-x', 'parts:', '  - first:', '      do: delete from a', '  - second:', '      do: delete from b', '  - third:', '      do: delete from a'));

        expect(Object.keys(all)).toEqual(['first', 'second', 'third']);
        expect(all.first).not.toBe(all.second);
        expect(all.third).toBe(all.first);
    });

    test.each([
        ['more white space', ['do: |', "  update   orders o", "     set status = upper( trim( o.status ) )", '', "   where o.id > 10 and o.status <> 'x  y'"]],
        ['one line', ["do: update orders o set status = upper(trim(o.status)) where o.id > 10 and o.status <> 'x  y'"]],
        ['comments', ['do: |', '  -- why this is needed', "  update orders o set status = upper(trim(o.status)) -- tidy", "  where o.id > 10 and o.status <> 'x  y'"]],
        ['a YAML comment', ["do: update orders o set status = upper(trim(o.status)) where o.id > 10 and o.status <> 'x  y' # tidy"]],
        ['keywords in another case', ['do: |', "  update orders o SET status = upper(trim(o.status)) WHERE o.id > 10 AND o.status <> 'x  y'"]],
        // M4.4-AC-22
        ['quotes around a name', ['do: |', "  update orders o set \"status\" = upper(trim(o.\"status\")) where o.id > 10 and o.status <> 'x  y'"]],
    ])('%s does not change it', (_what, body) => {
        expect(checksum(...body)).toBe(checksum(...UPDATE));
    });

    test.each([
        ['a name', "update orders o set status = upper(trim(o.Status)) where o.id > 10 and o.status <> 'x  y'"],
        ['a name in quotes in another case', "update orders o set \"Status\" = upper(trim(o.status)) where o.id > 10 and o.status <> 'x  y'"],
        ['the case of a function', "update orders o set status = Upper(trim(o.status)) where o.id > 10 and o.status <> 'x  y'"],
        ['a number', "update orders o set status = upper(trim(o.status)) where o.id > 11 and o.status <> 'x  y'"],
        ['a text', "update orders o set status = upper(trim(o.status)) where o.id > 10 and o.status <> 'x y'"],
        ['an operator', "update orders o set status = upper(trim(o.status)) where o.id >= 10 and o.status <> 'x  y'"],
        ['a keyword', "update orders o set status = upper(trim(o.status)) where o.id > 10 or o.status <> 'x  y'"],
        ['brackets', "update orders o set status = upper(trim(o.status)) where (o.id > 10) and o.status <> 'x  y'"],
    ])('%s changes it', (_what, statement) => {
        expect(checksum('do: |', `  ${statement}`)).not.toBe(checksum(...UPDATE));
    });

    // M4.4-AC-21
    test.each([['value', 'Value'], ['key', 'KEY'], ['type', 'Type']])('a name that is also a keyword counts with its characters: %s and %s differ', (word, other) => {
        expect(checksum(`do: update t set ${word} = 1`)).not.toBe(checksum(`do: update t set ${other} = 1`));
    });

    test('a keyword that can be a name counts with its characters also where it is a keyword', () => {
        expect(checksum('do: update t set a = 1')).not.toBe(checksum('do: UPDATE t set a = 1'));
        expect(checksum('do: update t set a = 1')).toBe(checksum('do: update t SET a = 1'));
    });

    // M4.4-AC-22
    test('a name and the same name in quotes are one name', () => {
        expect(checksum('do: update t set Price = 1')).toBe(checksum('do: update t set "Price" = 1'));
        expect(checksum('do: update t set value = 1')).toBe(checksum('do: update t set "value" = 1'));
        expect(checksum('do: update t set Price = 1')).not.toBe(checksum('do: update t set "price" = 1'));
    });

    // M4.4-AC-21
    test('the case of every letter of a name counts, also for the keywords that can be names', () => {
        const note = fs.readFileSync(fileURLToPath(new URL('../../../MIG-Ace-vault/migql/keywords.md', import.meta.url)), 'utf8');
        const nameKeywords = [...note.matchAll(/^\| `([a-z]+)` \| yes \|/gm)].map(row => row[1]);
        expect(nameKeywords.length).toBeGreaterThanOrEqual(26);
        const names = fc.oneof(fc.constantFrom(...nameKeywords), fc.constantFrom('price', 'status', 'customer_id'));

        fc.assert(fc.property(names, fc.nat(), (name, position) => {
            const index = position % name.length;
            const changed = name.substring(0, index) + name[index].toUpperCase() + name.substring(index + 1);
            fc.pre(changed !== name);

            expect(checksum(`do: update t set ${changed} = 1`)).not.toBe(checksum(`do: update t set ${name} = 1`));
            expect(checksum(`do: update t set ${name} = 1`)).toBe(checksum(`do: update t set "${name}" = 1`));
        }), { seed: 20261128, numRuns: 300 });
    });

    // M4.5-AC-03, M4.7-AC-04, M4.8-AC-29
    // M7.5-AC-09
    test.each([
        ['len(name)', 'length(name)'], ['char_length(name)', 'length(name)'], ['substr(name, 1, 2)', 'substring(name, 1, 2)'], ['nvl(name, 1)', 'coalesce(name, 1)'],
        ['ifnull(name, 1)', 'coalesce(name, 1)'], ['ucase(name)', 'upper(name)'], ['lcase(name)', 'lower(name)'], ['NVL(name, 1)', 'coalesce(name, 1)'],
    ])('a call by an alias has the checksum of the call by the main name: %s and %s', (alias, main) => {
        expect(checksum(`do: update t set a = ${alias}`)).toBe(checksum(`do: update t set a = ${main}`));
        expect(checksum(`when: ${alias} > 1`, 'do: delete from t')).toBe(checksum(`when: ${main} > 1`, 'do: delete from t'));
    });

    // M7.5-AC-09: rule v1 never changes for what was valid before; an alias was an error as a function, and valid as a name.
    test.each([
        ['a column', 'do: update t set len = 1', 'do: update t set length = 1'],
        ['a column in parentheses', 'do: update t set a = (len)', 'do: update t set a = (length)'],
        ['the table of an insert', 'do: insert into nvl (a) values (1)', 'do: insert into coalesce (a) values (1)'],
        ['a new table', 'do: create table substr (a integer)', 'do: create table substring (a integer)'],
        ['the table of an index', 'do: create index i on len (a)', 'do: create index i on length (a)'],
        ['a table that is referred to', 'do: alter table t add constraint c foreign key (a) references nvl (id)', 'do: alter table t add constraint c foreign key (a) references coalesce (id)'],
    ])('a name that is no function keeps its characters in the checksum: %s', (_what, alias, main) => {
        expect(checksum(alias)).not.toBe(checksum(main));
    });

    // M5.6-AC-03: with and without doc, and with two texts, the checksum is the same.
    test('the name of a part, former-names, retired, batch, expect-rows, the checks and doc do not count', () => {
        const body = ['do: update t set value = 1', 'verify-after: exists (select 1 from t)'];
        const expected = checksum(...body);
        const extras = fc.record({
            name: fc.constantFrom('p', 'link-status', 'renamed'),
            former: fc.option(fc.constantFrom('former-names: link-staus', 'former-names: [a, b-c]', 'former-names: [old]'), { nil: undefined }),
            retired: fc.option(fc.constantFrom('retired: Not needed any more.', 'retired: |\n        Filled by the application.'), { nil: undefined }),
            batch: fc.option(fc.constantFrom('batch: 20000 by id', 'batch: 5 by "Id"'), { nil: undefined }),
            expectRows: fc.option(fc.constantFrom('expect-rows: { at-least: 0, at-most: 50 }', 'expect-rows:\n          exactly: 5'), { nil: undefined }),
            doc: fc.option(fc.constantFrom('doc: Sets the value of every row.', 'doc: |\n        Sets the value.\n        Takes a lock on t.'), { nil: undefined }),
            position: fc.nat(2),
        });

        fc.assert(fc.property(extras, ({ name, former, retired, batch, expectRows, doc, position }) => {
            const added = ([former, retired, batch, expectRows, doc] as Array<string | undefined>).filter((line): line is string => line !== undefined).flatMap(line => line.split('\n').map(each => each.replace(/^ {8}/, '  ')));
            const entries = [...body.slice(0, position % (body.length + 1)), ...added, ...body.slice(position % (body.length + 1))];
            const text = lines('migration: 20260302-0900-x', 'parts:', `  - ${name}:`, ...entries.map(line => '      ' + line));

            expect(checksums(text)[name]).toBe(expected);
        }), { seed: 20261129, numRuns: 200 });
    });

    test('the other keys of a part count, the name of the part does not', () => {
        const plain = checksum('do: delete from t');

        expect(checksum('do: delete from t', 'when: true')).not.toBe(plain);
        expect(checksums(lines('migration: 20260302-0900-x', 'parts:', '  - other-name:', '      do: delete from t'))['other-name']).toBe(plain);
    });

    // M4.8-AC-29
    test('verify-before and verify-after do not count, on one line or with checks below them', () => {
        const plain = checksum('do: delete from t where c = 0');

        expect([
            checksum('verify-before: exists (select 1 from t)', 'do: delete from t where c = 0'),
            checksum('do: delete from t where c = 0', 'verify-after: not exists (select 1 from t where c = 0)'),
            checksum('verify-before:', '  - exists: t.c = 0', '  - none: t.c is null', 'do: delete from t where c = 0', 'verify-after:', '  - none: t.c = 0'),
            checksum('do: delete from t where c = 0', 'verify-after:', '  - none: t.c = 0', 'expect-rows:', '  at-most: 5'),
        ]).toEqual([plain, plain, plain, plain]);
        expect(checksum('verify-before:', '  - exists: t.c = 0', 'do: delete from t where c = 1')).not.toBe(plain);
    });

    test('an action on one line and as a block are two spellings and two checksums', () => {
        expect(checksum('column-rename: { table: customer, from: mail, to: email }'))
            .not.toBe(checksum('column-rename:', '  table: customer', '  from: mail', '  to: email'));
    });

    test('native text is taken as it is, without the white space at the ends of its lines and without its indentation', () => {
        const native = checksum('native:', '  postgresql: |', '    create index ix on book', '      using gin (title)');

        expect(checksum('native:', '  postgresql: |', '        create index ix on book   ', '          using gin (title)')).toBe(native);
        expect(checksum('native:', '  postgresql: |', '    create index ix on book', '    using gin (title)')).not.toBe(native);
        expect(checksum('native:', '  postgresql: |', '    CREATE index ix on book', '      using gin (title)')).not.toBe(native);
    });

    test('white space, comments and the case of keywords never change it', () => {
        // Keywords that cannot be names. The case of the others counts, see below.
        const KEYWORDS = /\b(set|where|and|is|not|null|select|from|in)\b/g;
        const statement = ['update', 'orders', 'o', 'set', 'status_id', '=', '(', 'select', 's.id', 'from', 'order_status', 's', 'where', "s.code = 'A  b'", ')',
            'where', 'o.status_id', 'is', 'null', 'and', 'o.id', 'not', 'in', '(', '1', ',', '2', ')'];
        const expected = checksum('do: |', `  ${statement.join(' ')}`);

        fc.assert(fc.property(
            fc.array(fc.constantFrom(' ', '  ', '\n        ', ' -- note\n        ', '\n\n          '), { minLength: statement.length, maxLength: statement.length }),
            fc.array(fc.boolean(), { minLength: statement.length, maxLength: statement.length }),
            (gaps, upper) => {
                const text = statement.map((piece, index) => (upper[index] ? piece.replace(KEYWORDS, word => word.toUpperCase()) : piece) + gaps[index]).join('');

                expect(checksum('do: |', `  ${text}`)).toBe(expected);
            }), { seed: 20261122, numRuns: 200 });
    });
});

/** The checksums of every part of the given files, as lines `<file> <part> <checksum>`. */
function listed(folder: string, files: string[]): string[] {
    return files.flatMap(file => Object.entries(checksums(fs.readFileSync(path.join(folder, file), 'utf8')))
        .map(([part, value]) => `${file.replace(/\\/g, '/').replace('.migql.yaml', '')} ${part} ${value}`));
}

// M4.1-AC-41
describe('Checksums that must never change', () => {
    const CATALOGUE = fileURLToPath(new URL('../../constructs', import.meta.url));
    const BOOKSHOP = fileURLToPath(new URL('../../../examples/bookshop/migrations', import.meta.url));
    const LIST = fileURLToPath(new URL('./checksums-v1.txt', import.meta.url));

    const current = [
        ...listed(CATALOGUE, fs.readdirSync(CATALOGUE, { withFileTypes: true }).filter(entry => entry.isDirectory()).flatMap(construct =>
            fs.readdirSync(path.join(CATALOGUE, construct.name, 'dsls')).sort().map(file => path.join(construct.name, 'dsls', file)))),
        ...listed(BOOKSHOP, fs.readdirSync(BOOKSHOP).sort()).map(line => `bookshop/${line}`),
    ];

    test('every part of the catalogue and of the bookshop has the checksum of the committed list', () => {
        const committed = fs.existsSync(LIST) ? fs.readFileSync(LIST, 'utf8').split('\n').filter(line => line.length > 0) : [];
        const known = new Map(committed.map(line => [line.substring(0, line.lastIndexOf(' ')), line]));
        const added = current.filter(line => !known.has(line.substring(0, line.lastIndexOf(' '))));
        // A new example adds a line. No line is ever changed: the generate run only appends.
        if (process.env.GENERATOR_TEST === 'generate' && added.length > 0) {
            fs.writeFileSync(LIST, [...committed, ...added].join('\n') + '\n');
        }

        const list = fs.readFileSync(LIST, 'utf8').split('\n').filter(line => line.length > 0);
        expect(current.filter(line => !list.includes(line))).toEqual([]);
    });

    // M4.8-AC-30
    test('changed once in M4.8, for the parts with verify-before or verify-after only; every other line is as before', () => {
        const before = fs.readFileSync(fileURLToPath(new URL('./checksums-v1-before-m4-8.txt', import.meta.url)), 'utf8').split('\n').filter(line => line.length > 0);
        const now = new Set(fs.readFileSync(LIST, 'utf8').split('\n'));
        const changed = before.filter(line => !now.has(line)).map(line => line.substring(0, line.lastIndexOf(' ')));
        const withChecks = [BOOKSHOP].flatMap(folder => fs.readdirSync(folder).sort().flatMap(file => {
            const text = fs.readFileSync(path.join(folder, file), 'utf8');
            return [...text.matchAll(/^ {2}- ([\w-]+):\n((?: {6}.*\n|\n)*)/gm)]
                .filter(part => /^ {6}verify-(before|after):/m.test(part[2]))
                .map(part => `bookshop/${file.replace('.migql.yaml', '')} ${part[1]}`);
        }));

        expect(changed).toEqual(withChecks);
    });
});
