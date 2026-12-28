import { describe, expect, test } from 'vitest';
import * as fs from 'node:fs';
import * as path from 'node:path';
import { pathToFileURL } from 'node:url';
import { loadGrammars, nativeColours } from '../../src/lsp/native-colours.js';
import { temporaryFolder } from '../../../tools/testing/temporary-folder.js';

/** The colours of a text, each as `<the coloured text>: <kind>`, in the order of the text. */
async function coloured(sql: string, dialect = 'postgresql'): Promise<string[]> {
    const lines = sql.split('\n');
    return (await nativeColours(dialect, sql)).map(token => `${lines[token.line].substring(token.character, token.character + token.length)}: ${token.type}`);
}

// M8.5-AC-07
describe('The colours of native SQL of PostgreSQL', () => {
    test('are those of its words: keywords, names, texts, numbers, operators, types and comments', async () => {
        expect(await coloured("create index ix_orders_open on orders (created_at desc) where status = 'OPEN' and total > 10; -- the open ones")).toEqual([
            'create: keyword', 'index: keyword', 'ix_orders_open: variable', 'on: keyword', 'orders: variable', 'created_at: variable', 'desc: keyword',
            'where: keyword', 'status: variable', '=: operator', "'OPEN': string", 'and: keyword', 'total: variable', '>: operator', '10: number', '-- the open ones: comment',
        ]);
    });

    test('have the place of each word in a text of several lines, and a word of several lines is coloured line by line', async () => {
        const tokens = await nativeColours('postgresql', "alter table orders\n  add column note text default 'no\n  note';");

        expect(tokens.filter(token => token.type === 'string')).toEqual([{ line: 1, character: 31, length: 3, type: 'string' }, { line: 2, character: 2, length: 5, type: 'string' }]);
        expect(tokens[0]).toEqual({ line: 0, character: 0, length: 5, type: 'keyword' });
        expect(tokens.find(token => token.line === 1)).toEqual({ line: 1, character: 2, length: 3, type: 'keyword' });
    });

    test('never overlap, and stand in the order of the text', async () => {
        const tokens = await nativeColours('postgresql', "select count(*)::bigint as n, lower(name) from customer c join orders o on o.customer_id = c.id where c.created_at > now() - interval '1 day';");

        const ends = tokens.map(token => [token.line, token.character, token.character + token.length]);
        expect(ends.every(([line, from], index) => index === 0 || line > ends[index - 1][0] || from >= ends[index - 1][2])).toBe(true);
        expect(tokens.length).toBeGreaterThan(20);
    });

    test('a text that the grammar does not read to its end still has the colours of what it read, and nothing is reported', async () => {
        expect(await coloured('select from where; update orders set')).toEqual(expect.arrayContaining(['select: keyword', 'update: keyword', 'orders: variable']));
    });
});

// M8.5-AC-07, with the owner's word of 28 December: PL/pgSQL too
describe('The colours of PL/pgSQL inside native SQL', () => {
    const BLOCK = ['do $$', 'declare', '    v_count integer := 0;', 'begin', "    -- count the open orders", "    select count(*) into v_count from orders where status = 'OPEN';", '    if v_count > 100 then',
        "        raise notice 'many: %', v_count;", '    end if;', 'end', '$$;'].join('\n');

    test('the body of a do block has the colours of PL/pgSQL, and the SQL inside it those of SQL', async () => {
        const found = await coloured(BLOCK);

        expect(found).toEqual(expect.arrayContaining(['do: keyword', 'declare: keyword', 'begin: keyword', 'if: keyword', 'then: keyword', 'raise: keyword', 'end: keyword',
            '-- count the open orders: comment', 'select: keyword', 'from: keyword', 'orders: variable', "'OPEN': string", "'many: %': string", '100: number']));
        // The body is no longer one long text.
        expect(found.filter(each => each.endsWith(': string')).every(each => each.length < 20)).toBe(true);
        expect(found).toEqual(expect.arrayContaining(['$$: string']));
    });

    test('the body of a function in PL/pgSQL too, and the body of a function in SQL has the colours of SQL', async () => {
        const plpgsql = await coloured("create function order_count() returns bigint language plpgsql as $body$\nbegin\n    return (select count(*) from orders);\nend\n$body$;");
        const sql = await coloured("create function order_count() returns bigint language sql as $$ select count(*) from orders $$;");

        expect(plpgsql).toEqual(expect.arrayContaining(['begin: keyword', 'return: keyword', 'select: keyword', 'orders: variable', 'end: keyword']));
        expect(sql).toEqual(expect.arrayContaining(['select: keyword', 'from: keyword', 'orders: variable']));
    });

    test('a body in a language that MIG-Ace has no grammar for stays one text', async () => {
        expect(await coloured("create function f() returns int language plpython3u as $$ return 1 $$;")).toContain('$$ return 1 $$: string');
    });
});

describe('The colours of native SQL of another database', () => {
    test('are none yet: the key of the native part picks the grammar, and only PostgreSQL has one', async () => {
        expect(await nativeColours('oracle', 'select 1 from dual')).toEqual([]);
    });
});

describe('The grammars of the colours', () => {
    test('are loaded from the folder of MigQL', async () => {
        expect(await loadGrammars(new URL('../../grammars/', import.meta.url))).toBeDefined();
    });

    test('that are not there, or that are no grammars, give no colours and no error', async () => {
        const folder = temporaryFolder('migql-grammars-');
        for (const file of ['postgres.wasm.gz', 'plpgsql.wasm.gz', 'postgres-highlights.scm', 'plpgsql-highlights.scm']) {
            fs.writeFileSync(path.join(folder, file), 'no grammar');
        }

        expect(await loadGrammars(undefined)).toBeUndefined();
        expect(await loadGrammars(pathToFileURL(`${folder}${path.sep}`))).toBeUndefined();
    });
});
