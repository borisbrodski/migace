import { describe, expect, test } from 'vitest';
import { runScript, ScriptFailed } from '../src/index.js';

/** A fake connection: records what is sent, and answers as the test says. */
function connection(answers: Record<string, unknown> = {}) {
    const sent: string[] = [];
    const execute = async (sql: string, onNotice: (message: string) => void) => {
        sent.push(sql);
        const answer = answers[sql];
        if (answer instanceof Error) {
            throw answer;
        }
        if (typeof answer === 'string') {
            onNotice(answer);
            return [];
        }
        // As in a database, the column has the name that the statement gives it with "as".
        const named = /\bas (?:"([^"]+)"|(\w+))\s*$/.exec(sql);
        return answer === undefined ? [] : [{ [named?.[1] ?? named?.[2] ?? 'run']: answer }];
    };
    return { sent, execute };
}

const script = (...lines: string[]) => ['-- @migace script format=3', ...lines].join('\n') + '\n';

// M4.1-AC-11
describe('The reference runner', () => {
    test('sends one statement at a time, in the order of the script', async () => {
        const { sent, execute } = connection();

        await runScript(script('select 1', ';', 'select', '  2', '', ';', 'select 3', ';'), execute);

        expect(sent).toEqual(['select 1', 'select\n  2', 'select 3']);
    });

    // M7.21-AC-02
    test('runs a guarded statement only if its guard query returns true', async () => {
        const { sent, execute } = connection({ 'select yes() as migace_guard': true, 'select no() as migace_guard': false });

        await runScript(script(
            'select yes() as migace_guard', '\\gset', '\\if :migace_guard', 'create index concurrently a on t (c)', ';', '\\endif',
            'select no() as migace_guard', '\\gset', '\\if :migace_guard', 'create index concurrently b on t (c)', ';', '\\endif',
            'select 3', ';',
        ), execute);

        expect(sent).toEqual(['select yes() as migace_guard', 'create index concurrently a on t (c)', 'select no() as migace_guard', 'select 3']);
    });

    test('stops at the first error and sends nothing after it', async () => {
        const { sent, execute } = connection({ 'select 2': new Error('division by zero') });

        await expect(runScript(script('select 1', ';', 'select 2', ';', 'select 3', ';'), execute))
            .rejects.toThrow(ScriptFailed);

        expect(sent).toEqual(['select 1', 'select 2']);
    });

    // M4.1-AC-12
    test('the error carries the message of the database, and the label of the statement if it has one', async () => {
        const { execute } = connection({ 'select 1': new Error('20260302-0900-a, part p: division by zero'), 'create index concurrently a on t (c)': new Error('could not create unique index "a"') });

        await expect(runScript(script('select 1', ';'), execute)).rejects.toThrow('20260302-0900-a, part p: division by zero');
        await expect(runScript(script('-- @migace label="20260302-0900-b, part index"', 'create index concurrently a on t (c)', ';'), execute))
            .rejects.toThrow('20260302-0900-b, part index: could not create unique index "a"');
    });

    test('passes the notices of the server to the caller', async () => {
        const { execute } = connection({ 'select 1': 'first notice', 'select 2': 'second notice' });
        const notices: string[] = [];

        await runScript(script('select 1', ';', 'select 2', ';'), execute, { onNotice: notice => notices.push(notice) });

        expect(notices).toEqual(['first notice', 'second notice']);
    });

    // M4.1-AC-39
    test('sends the parameters of the run as session settings before the first statement', async () => {
        const { sent, execute } = connection();

        await runScript(script('select 1', ';'), execute, { parameters: { schema: 'book shop', note: "it's" } });

        expect(sent).toEqual([
            "select set_config('migace.schema', 'book shop', false)",
            "select set_config('migace.note', 'it''s', false)",
            "select set_config('migace.parameters', 'schema,note', false)",
            'select 1',
        ]);
    });

    test('a parameter with a name that is no plain word is refused', async () => {
        const { execute } = connection();

        await expect(runScript(script(), execute, { parameters: { "x', 'y": '1' } })).rejects.toThrow('The name of a parameter is made of letters, digits and underscores');
    });

    // M4.1-AC-08
    test('refuses a script of a format it does not know, and a text that is no script', async () => {
        const { sent, execute } = connection();

        await expect(runScript('-- @migace script format=4\nselect 1\n;\n', execute)).rejects.toThrow('This runner reads the script format 3. The script has the format 4.');
        // The formats before had marker lines of MIG-Ace where this one has the lines of psql.
        await expect(runScript('-- @migace script format=1\n-- @migace statement\nselect 1\n', execute)).rejects.toThrow('This runner reads the script format 3. The script has the format 1.');
        await expect(runScript('select 1\n', execute)).rejects.toThrow('This is no migration script: its first line is not "-- @migace script format=…".');
        expect(sent).toEqual([]);
    });

    // M7.21-AC-05
    test('a line that is none of the script is an error with its number, and nothing is sent', async () => {
        const { sent, execute } = connection();
        const refused = (...lines: string[]) => expect(runScript(script(...lines), execute)).rejects;

        await refused('-- @migace surprise', 'select 1', ';').toThrow('Line 2: unknown line "-- @migace surprise".');
        await refused('select 1', ';', '\\i other.sql').toThrow('Line 4: "\\i" is no line that a runner reads. A script has \\if, \\elif, \\else, \\endif, \\gset and \\set.');
        await refused('select 1').toThrow('Line 2: this statement has no end, a line that holds ";" alone.');
        await refused("select 'a", '\\if b', "c'", ';').toThrow('Line 3: "\\if" inside the statement of line 2. A line of a statement never starts with a backslash, and a statement ends with ";" or "\\gset" alone in a line.');
        await refused('\\gset').toThrow('Line 2: \\gset without a query before it.');
        await refused('\\if true', 'select 1', ';').toThrow('Line 2: this \\if has no \\endif.');
        await refused('\\endif').toThrow('Line 2: \\endif without an \\if.');
        await refused('\\else').toThrow('Line 2: \\else without an \\if, or a second one.');
        await refused('\\if true', '\\else', '\\elif true', '\\endif').toThrow('Line 4: \\elif without an \\if, or behind its \\else.');
        await refused('\\if', '\\endif').toThrow('Line 2: \\if takes one word.');
        await refused('\\if :a :b', '\\endif').toThrow('Line 2: \\if takes one word.');
        await refused('\\set name').toThrow('Line 2: \\set takes a name and a value.');
        await refused('\\set a-b c').toThrow('Line 2: \\set takes a name and a value.');
        await refused('\\else now', '\\endif').toThrow('Line 2: "\\else" is no line that a runner reads.');
        await refused('\\if true', '-- @migace finally', '\\endif').toThrow('Line 3: "-- @migace finally" inside the \\if of line 2.');
        await refused('-- @migace stored-fingerprint').toThrow('Line 2: unknown line "-- @migace stored-fingerprint".');
        await refused('-- @migace label="a" more').toThrow('Line 2: unknown line "-- @migace label="a"".');
        expect(sent).toEqual([]);
    });

    // M7.21-AC-05
    test('an answer that psql would not take is an error of the run, with the number of the line', async () => {
        const failing = (answers: Record<string, unknown>, ...lines: string[]) => expect(runScript(script(...lines), connection(answers).execute)).rejects;

        await failing({}, 'select wanted() as migace_guard', '\\gset').toThrow('Line 3: the query before \\gset returned no row.');
        await failing({ 'select 1 as "a b"': 1 }, 'select 1 as "a b"', '\\gset').toThrow('Line 3: the column "a b" of the query before \\gset is no name of a variable.');
        await failing({}, '\\if :never_set', '\\endif').toThrow('Line 2: \\if :never_set has no value.');
        await failing({}, '\\set wanted perhaps', '\\if :wanted', '\\endif').toThrow('Line 3: the word of this \\if is "perhaps", which is neither true nor false.');
    });

    test('it knows nothing about the ledger, snippets or parts', async () => {
        const source = await import('node:fs').then(fs => fs.readFileSync(new URL('../src/runner.ts', import.meta.url), 'utf8'));

        expect(source).not.toMatch(/ledger|snippet|\bpart\b/i);
    });
});

// M5.3-AC-07
describe('The hooks of the reference runner', () => {
    test('are called before every statement with its label, and once after the last statement before the finally part', async () => {
        const { sent, execute } = connection();
        const calls: string[] = [];

        await runScript(script(
            'select 1', ';', '-- @migace label="a, part p"', 'select 2', ';', '-- @migace finally', 'select 3', ';',
        ), async (sql, onNotice) => {
            calls.push(`send ${sql}`);
            return execute(sql, onNotice);
        }, {
            beforeStatement: async label => {
                calls.push(`before ${label ?? '-'}`);
            },
            afterStatements: async () => {
                calls.push('after');
            },
        });

        expect(calls).toEqual(['before -', 'send select 1', 'before a, part p', 'send select 2', 'after', 'send select 3']);
        expect(sent).toEqual(['select 1', 'select 2', 'select 3']);
    });

    test('an error of a hook ends the run like an error of a statement, and the finally part is sent', async () => {
        const { sent, execute } = connection();

        const run = runScript(script('select 1', ';', '-- @migace finally', 'select 3', ';'), execute, {
            beforeStatement: () => Promise.reject(new Error('the rows of the snippet could not be inserted')),
        });

        await expect(run).rejects.toThrow('the rows of the snippet could not be inserted');
        expect(sent).toEqual(['select 3']);
    });
});
