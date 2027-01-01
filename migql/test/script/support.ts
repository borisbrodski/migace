import * as fs from 'node:fs';
import * as path from 'node:path';
import { fileURLToPath } from 'node:url';
import { PGlite } from '@electric-sql/pglite';
import type { Plan, SchemaModel } from '@openbrod/migace-core';
import { fingerprintOf, PostgresqlSchemaReader, RUN_SETTINGS, type RunOptions, runScript, statementsOfScript, writeScript } from '@openbrod/migace-postgresql';
import { type CompileOptions, compilePlan } from '../../generators/postgresql/plan.js';
import { loadProject } from '../../src/project.js';
import { projectWith } from '../plan/project-folder.js';

const BOOKSHOP_BASELINE = fileURLToPath(new URL('../../../tools/bookshop-baseline/1.0.0', import.meta.url));
export const BOOKSHOP_SCHEMA = fileURLToPath(new URL('../../../examples/bookshop/schema', import.meta.url));
export const BOOKSHOP_MIGRATIONS = fileURLToPath(new URL('../../../examples/bookshop/migrations', import.meta.url));

/** The bookshop of release 1.0.0, the baseline: a database before any snippet ran. */
const RELEASE_1_0_0 = fs.readdirSync(BOOKSHOP_BASELINE).filter(file => file.endsWith('.sql')).sort();

type Row = Record<string, unknown>;

/** The script of a project without snippets and without a schema folder: on an empty schema it creates the ledger and nothing else. */
export function emptyLedgerScript(ledgerPrefix = 'mig_'): string {
    return writeScript({ ledgerPrefix, snippets: [], install: [], objects: [], extensions: [], findings: [] });
}

/** The statements of release 1.0.0 of the bookshop, the baseline. */
export const baseline = () => RELEASE_1_0_0.map(file => fs.readFileSync(path.join(BOOKSHOP_BASELINE, file), 'utf8'));

/** The state of a session that a run must not change. */
export const SESSION_STATE = `select current_setting('search_path') as search_path, current_setting('lock_timeout') as lock_timeout,
    current_setting('statement_timeout') as statement_timeout,
    current_setting('standard_conforming_strings') as strings,
    current_setting('default_transaction_read_only') as read_only,
    (select coalesce(string_agg(name || '=' || value, ', ' order by name), '') from (select name, current_setting('migace.' || name, true) as value
        from unnest(array[${RUN_SETTINGS.map(name => `'${name}'`).join(', ')}]) as name) settings where value <> '') as settings,
    (select count(*)::integer from pg_locks where locktype = 'advisory' and pid = pg_backend_pid()) as locks,
    (select count(*)::integer from pg_proc where pronamespace = pg_my_temp_schema() and proname like 'migace%') as functions`;

/**
 * A PostgreSQL in the test process on which migration scripts run. Every call of `bookshop` or `empty`
 * gives a new schema, so one database serves a whole test file.
 */
export function createScriptDatabase() {
    const database = new PGlite();
    const ready = database.waitReady;
    let count = 0;
    let schema = '';
    const query = async (sql: string, parameters?: unknown[]) => (await database.query<Row>(sql, parameters)).rows;
    const newSchema = async (ledgerPrefix: string, ...sql: string[]) => {
        await ready;
        schema = `shop_${++count}`;
        await database.exec(`create schema ${schema}`);
        // A baseline carries its ledger: a schema with tables and without a ledger is not taken over by a run.
        await runChecked(emptyLedgerScript(ledgerPrefix), { schema, install: 'yes' }, []);
        await database.exec(`delete from ${schema}.${ledgerPrefix}run; delete from ${schema}.${ledgerPrefix}log; set search_path to ${schema}, public;`);
        for (const statement of sql) {
            await database.exec(statement);
        }
        await database.exec('set search_path to public');
    };
    const send = async (sql: string, onNotice: (message: string) => void) =>
        (await database.query<Row>(sql, [], { onNotice: notice => onNotice(notice.message ?? '') })).rows;
    /**
     * Runs a script and checks that the session is as it was before: the tests share one session, as the connections of a pool do.
     * A run that leaves something behind fails, and the session is cleaned for the next test.
     */
    const runChecked = async (script: string, parameters: Record<string, string>, notices: string[], options: RunOptions = {}): Promise<void> => {
        const before = await sessionState();
        let failure: unknown;
        try {
            await runScript(script, send, { ...options, parameters, onNotice: notice => notices.push(notice) });
        } catch (error) {
            failure = error;
        }
        const after = await sessionState();
        if (JSON.stringify(after) !== JSON.stringify(before)) {
            await database.exec(`select pg_advisory_unlock_all(); set search_path to public; reset lock_timeout; reset statement_timeout;
                select set_config('migace.' || name, '', false) from unnest(array[${RUN_SETTINGS.map(name => `'${name}'`).join(', ')}]) as name`);
            throw new Error(`The run left the session changed.\nBefore: ${JSON.stringify(before)}\nAfter:  ${JSON.stringify(after)}\nError of the run: ${String(failure)}`);
        }
        if (failure !== undefined) {
            throw failure;
        }
    };
    const sessionState = async () => (await query(SESSION_STATE))[0];
    const run = async (script: string, parameters: Record<string, string> = { schema, install: 'yes' }): Promise<string[]> => {
        const notices: string[] = [];
        await runChecked(script, parameters, notices);
        return notices;
    };
    return {
        /** A new schema with the bookshop of release 1.0.0, and what the test adds. */
        bookshop: (...more: string[]) => newSchema('mig_', ...baseline(), ...more),
        /** The same with a ledger of another prefix. */
        bookshopWithLedger: (ledgerPrefix: string) => newSchema(ledgerPrefix, ...baseline()),
        /** A new schema with an empty ledger and what the test gives. */
        empty: (...sql: string[]) => newSchema('mig_', ...sql),
        /** A new schema without anything, not even a ledger: a run installs. */
        bare: async () => {
            await ready;
            schema = `shop_${++count}`;
            await database.exec(`create schema ${schema}`);
        },
        schema: () => schema,
        /** Runs statements in the session as it is, without changing its search path. */
        session: async (sql: string) => (await database.query<Row>(sql)).rows,
        /** Runs a statement in the schema of the test. */
        exec: async (sql: string) => {
            await database.exec(`set search_path to ${schema}, public; ${sql}; set search_path to public`);
        },
        /** The rows of a query in the schema of the test. */
        rows: async (sql: string): Promise<Row[]> => {
            await database.exec(`set search_path to ${schema}, public`);
            try {
                return await query(sql);
            } finally {
                await database.exec('set search_path to public');
            }
        },
        /** Sends a script through the reference runner and returns the notices of the server. */
        run,
        /**
         * Sends a script as a launcher does that has the fingerprint file of the script: it asks the database first.
         * Returns the notices and the statements that the script got; the parameters and the question are not among them.
         */
        launch: async (script: string, parameters: Record<string, string> = { schema, install: 'yes' }, options: RunOptions = {}): Promise<{ notices: string[], statements: number }> => {
            const notices: string[] = [];
            let statements = 0;
            await runChecked(script, parameters, notices, {
                fingerprintFile: { text: JSON.stringify({ fingerprint: fingerprintOf(script), script: 'migration-script-pg.sql', 'ledger-prefix': 'mig_', format: 3 }), script: 'migration-script-pg.sql' },
                ...options,
                beforeStatement: async () => {
                    statements++;
                },
            });
            return { notices, statements };
        },
        /**
         * Sends the start of a script, as a session does that is lost in the middle: the end of the script, which gives the
         * session back, never comes. The session of the tests is cleaned by hand afterwards.
         */
        interrupted: async (start: string, parameters: Record<string, string> = { schema, install: 'yes' }): Promise<void> => {
            await runScript(start, send, { parameters, onNotice: () => undefined });
            await database.exec(`select pg_advisory_unlock_all(); set search_path to public; reset lock_timeout; reset statement_timeout;
                select set_config('migace.' || name, '', false) from unnest(array[${[...RUN_SETTINGS, 'phase', 'part_phase', 'phase_done'].map(name => `'${name}'`).join(', ')}]) as name;
                do $$ declare v_function regprocedure; begin
                    for v_function in select p.oid::regprocedure from pg_proc p where p.pronamespace = pg_my_temp_schema() and p.proname like 'migace%' loop
                        execute 'drop routine ' || v_function;
                    end loop;
                end $$`);
        },
        /** Runs a script that must fail. Returns the message of the error and the notices before it. */
        runFailing: async (script: string, parameters: Record<string, string> = { schema, install: 'yes' }, options: RunOptions = {}): Promise<{ error: string, notices: string[] }> => {
            const notices: string[] = [];
            try {
                await runChecked(script, parameters, notices, options);
            } catch (error) {
                return { error: (error as Error).message, notices };
            }
            throw new Error(`The script did not fail. Notices:\n${notices.join('\n')}`);
        },
        /** What a run must leave as it found it: the search path, the limits, the settings of MIG-Ace, its locks and its functions. */
        sessionState,
        model: (options: { ledgerPrefix?: string } = {}): Promise<SchemaModel> => new PostgresqlSchemaReader(query, { schema, ...options }).read(),
    };
}

/** The script of a project folder. */
/** The line of a script behind which its last statements stand: those that a runner sends also after an error. */
export const FINALLY = '-- @migace finally';

/**
 * The statements of a script and its queries before `\gset`, as a session can send them one by one: those of the run,
 * and those behind the line of `finally`. A query of a guard is among them, and the statement it guards too, but for
 * the guard of the session, which holds only for a run that a pooler moved.
 */
export function mainAndLast(script: string): [string[], string[]] {
    const finallyLine = script.split('\n').indexOf(FINALLY) + 1;
    // Without the statement that ends a run which finds itself in another session: its guard never holds in a session of its own.
    // The statement that takes the lock of the run says the same words where it is not in the session of the run, and it stays.
    const statements = statementsOfScript(script).filter(each => !each.sql.includes('This statement reached another session') || each.sql.includes('pg_try_advisory_lock'));
    return [statements.filter(each => each.line < finallyLine).map(each => each.sql), statements.filter(each => each.line > finallyLine).map(each => each.sql)];
}

/** The script up to the first statement that has the given text, without that statement: what a run sent whose session ended there. */
export function upTo(script: string, text: string): string {
    const statement = statementsOfScript(script).find(each => each.sql.includes(text));
    if (!statement) {
        throw new Error(`The script has no statement with the text ${text}`);
    }
    return script.split('\n').slice(0, statement.line - 1).join('\n') + '\n';
}

/** The query with which a runner asks for the fingerprint that the database holds, as the script has it in a line of information. */
export function storedFingerprintQuery(script: string): string {
    return /^-- @migace stored-fingerprint (.*)$/m.exec(script)![1];
}

export async function scriptOf(folder: string, options: CompileOptions = {}): Promise<string> {
    return writeScript(await planOf(folder, options));
}

export async function planOf(folder: string, options: CompileOptions = {}): Promise<Plan> {
    return compilePlan(await loadProject(folder), options);
}

/** The script of snippets that are given as `name: [lines after the name and the uid]`. */
export async function scriptWith(snippets: Record<string, string[]>, options: CompileOptions = {}): Promise<string> {
    return scriptOf(projectWith(snippets), options);
}

/**
 * A script as a build before M7.39 wrote it: a step that failed left what the steps before it had made. Installations
 * that such a script broke are still there, and a part also stops so where its session ends in the middle of a step.
 */
export function leavingWhatItMade(script: string): string {
    const taking = "    if current_setting('migace.dry') = 'yes' or p_step < 2 or ";
    if (script.split(taking).length !== 2) {
        throw new Error('The script has no function that takes away what the steps before a failure made, or not in the form that this helper knows.');
    }
    return script.replace(taking, '    if true or ');
}
