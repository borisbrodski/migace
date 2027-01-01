import { withStayingExpressions } from './expression-forms.js';
import { withReadSettings } from './read-settings.js';
import type { CheckToAsk, Database, SchemaModel } from '@openbrod/migace-core';
import { runScript, ScriptFailed } from './runner.js';
import { DECIDE_AGAIN_PARAMETER, DRY_RUN_PARAMETER } from './script.js';
import { PostgresqlSchemaReader, type NotCompared } from './schema-reader.js';

/**
 * The proof builds its databases itself, each from nothing: its runs may install. A run on a database of a user installs
 * only when the caller allows it.
 */
export const INSTALLS = { install: 'yes' };

/**
 * The steps of the proof loop on PostgreSQL, each on a database of the interface of `core/`: build the expected schema,
 * load a baseline, run the script, read the model. The proof loop and the tests of MIG-Ace use the same steps.
 */

/** A statement of a file, with its line for messages. */
export interface SqlStatement {
    file: string;
    line: number;
    sql: string;
}

/** PostgreSQL refused a statement of a file. */
export class StatementFailed extends Error {
    constructor(readonly statement: SqlStatement, message: string) {
        super(message);
    }
}

/** The result of a run of the script. A failure names the part, the statement and the message of PostgreSQL. */
export interface RunResult {
    notices: string[];
    failure?: { label: string, statement?: string, message: string };
}

const quoted = (name: string) => `"${name.replace(/"/g, '""')}"`;

/** The schema that the application expects: the statements of `schema/` in their order, in the schema of the run. */
export async function buildSchema(database: Database, schema: string, statements: SqlStatement[]): Promise<void> {
    await database.send(`create schema if not exists ${quoted(schema)}; set search_path to ${quoted(schema)}`);
    await loadStatements(database, statements);
}

/**
 * Sends the statements one by one. The first that fails ends the load with its file and line. Afterwards the session
 * has its settings back: a dump sets an empty search path and keeps notices away, which a run must not inherit.
 */
export async function loadStatements(database: Database, statements: SqlStatement[]): Promise<void> {
    for (const statement of statements) {
        try {
            await database.send(statement.sql);
        } catch (error) {
            throw new StatementFailed(statement, (error as Error).message);
        }
    }
    await database.send('reset all');
}

/** The line of a `COPY … FROM stdin` in a dump, which a database of the process cannot load. */
export function copyLine(text: string): number | undefined {
    const index = text.split(/\r?\n/).findIndex(line => /^COPY\s.+\sFROM\s+stdin;\s*$/i.test(line));
    return index < 0 ? undefined : index + 1;
}

/**
 * A dump without the lines `\\restrict` and `\\unrestrict` that pg_dump writes since PostgreSQL 17.6 and 18.0: commands of psql
 * that protect the dump while psql reads it. They become empty lines, so that every other line keeps its number.
 */
export function withoutRestrict(text: string): string {
    return text.replace(/^\\(?:un)?restrict \S+[ \t]*$/gm, '');
}

/** The first command of psql in a dump, with its line: a line that starts with a backslash. */
export function psqlCommand(text: string): { line: number, command: string } | undefined {
    const lines = text.split(/\r?\n/);
    const index = lines.findIndex(line => /^\\[a-z]/i.test(line));
    return index < 0 ? undefined : { line: index + 1, command: lines[index].split(/\s/)[0] };
}

/** Whether the schema has the ledger of MIG-Ace with the prefix. */
export async function hasLedger(database: Database, schema: string, prefix: string): Promise<boolean> {
    const [row] = await database.query('select to_regclass(quote_ident($1) || \'.\' || quote_ident($2)) is not null as found', [schema, `${prefix}meta`]);
    return row.found === true;
}

/** The model as the session of the database gives it, with the expressions of its tables in the form in which their text stays. */
async function readAsItIs(database: Database, schema: string, prefix: string): Promise<SchemaModel> {
    return withStayingExpressions(database, schema, await new PostgresqlSchemaReader((sql, parameters) => database.query(sql, parameters), { schema, ledgerPrefix: prefix }).read());
}

/**
 * The model of the schema, without the tables of the ledger. An expression of a table is in the form in which its text
 * stays, so that a schema that was installed and one that was loaded from a dump read alike. It is read with the fixed
 * settings of `READ_SETTINGS`, whatever the session was set to, and the session has its own again afterwards.
 */
export async function readModel(database: Database, schema: string, prefix: string): Promise<SchemaModel> {
    return withReadSettings(database, schema, () => readAsItIs(database, schema, prefix));
}

/** The objects of the schema of a kind that the model does not read. */
export function readNotCompared(database: Database, schema: string, prefix: string): Promise<NotCompared[]> {
    return new PostgresqlSchemaReader((sql, parameters) => database.query(sql, parameters), { schema, ledgerPrefix: prefix }).notCompared();
}

/** Runs the script through the reference runner with the schema of the run, and with `more` parameters of the run. */
export async function runOn(database: Database, script: string, schema: string, prefix = 'mig_', more: Record<string, string> = {}): Promise<RunResult> {
    const notices: string[] = [];
    try {
        await runScript(script, (sql, onNotice) => database.send(sql, onNotice), { parameters: { schema, ...INSTALLS, ...more }, onNotice: notice => notices.push(notice) });
        return { notices };
    } catch (error) {
        if (!(error instanceof ScriptFailed)) {
            throw error;
        }
        return { notices, failure: await failureOf(database, schema, prefix, error) };
    }
}

/**
 * Runs one phase of a script with phases on a database that has its ledger. `afterPart` is called whenever the run
 * leaves statements with one label and the ledger has recorded something since the call before, with that label:
 * the proof of a rolling upgrade looks at the schema there, as an instance of the release before would find it.
 * The last statements of a script belong to no part, so every part is left before the run ends.
 */
export async function runPhase(database: Database, script: string, schema: string, prefix: string, phase: 'start' | 'finish',
    afterPart?: (label: string) => Promise<void>): Promise<RunResult> {
    const notices: string[] = [];
    const records = async () => Number((await database.query(`select coalesce(max(id), 0) as last from ${quoted(schema)}.${quoted(`${prefix}part_run`)}`))[0].last);
    let current: string | undefined;
    let recorded = afterPart ? await records() : 0;
    const leave = async () => {
        if (current === undefined || !afterPart) {
            return;
        }
        const now = await records();
        if (now !== recorded) {
            recorded = now;
            await afterPart(current);
        }
    };
    try {
        await runScript(script, (sql, onNotice) => database.send(sql, onNotice), {
            parameters: { schema, phase, ...INSTALLS },
            onNotice: notice => notices.push(notice),
            beforeStatement: async label => {
                if (label !== current) {
                    await leave();
                    current = label;
                }
            },
        });
        return { notices };
    } catch (error) {
        if (!(error instanceof ScriptFailed)) {
            throw error;
        }
        return { notices, failure: await failureOf(database, schema, prefix, error) };
    }
}

/** The failed try of the run, which the ledger records with its statement; a failure outside a part as the runner saw it. */
export async function failureOf(database: Database, schema: string, prefix: string, error: ScriptFailed): Promise<NonNullable<RunResult['failure']>> {
    if (await hasLedger(database, schema, prefix)) {
        const [failed] = await database.query(`select snippet_name, part, sql, error_message from ${quoted(schema)}.${quoted(`${prefix}part_run`)} ` +
            `where run_id = (select max(id) from ${quoted(schema)}.${quoted(`${prefix}run`)}) and state = 'failed' order by id desc limit 1`);
        if (failed) {
            return { label: `${String(failed.snippet_name)}, part ${String(failed.part)}`, statement: failed.sql as string, message: String(failed.error_message) };
        }
    }
    return { label: 'the script', message: error.message };
}

/**
 * The check constraints, as `table.name`, that hold for a row in which every column is empty: what the proof of a
 * rolling upgrade asks about a new check whose columns the release before does not write. PostgreSQL lets a row in
 * unless the expression is false, so an expression without a value holds.
 */
export async function checksThatHoldWhenEmpty(database: Database, schema: string, checks: CheckToAsk[]): Promise<Set<string>> {
    const hold = new Set<string>();
    for (const each of checks) {
        const [{ holds }] = await database.query(`select (${each.expression}) is distinct from false as holds from (select (null::${quoted(schema)}.${quoted(each.table)}).*) as empty_row`);
        if (holds === true) {
            hold.add(`${each.table}.${each.check}`);
        }
    }
    return hold;
}

/** What the dry run of a script said before a run of the proof, to hold against that run. */
export interface DryRunBefore {
    /** The parts that it said would run, or would run again, as `<snippet>, part <part>`. */
    wouldRun: string[];
    /** The parts whose condition is asked when they run, because a part before them would run. */
    tried: string[];
    /** The parts that it would leave out as the database is. */
    leftOut: string[];
    /**
     * Called after the run that followed: what the dry run got wrong. It must end without an error, change nothing,
     * and the parts that it said would run are the parts that ran. With `rowsOnTheWay` the run inserted rows between
     * its parts, so a condition can have another answer than the dry run got: then a part that was left out may run,
     * and one that would run may be left out by its condition.
     */
    problems(options?: { rowsOnTheWay?: boolean }): Promise<string[]>;
}

/**
 * Plays the dry run of a script, with the parameters that the run after it will have. A host sees this before every
 * upgrade, so the proof holds it against what then happens.
 */
export async function dryRunBefore(database: Database, script: string, schema: string, prefix: string, more: Record<string, string> = {}): Promise<DryRunBefore> {
    const table = (name: string) => `${quoted(schema)}.${quoted(`${prefix}${name}`)}`;
    // Everything a run could change, cheaply: the rows of the ledger, and the version of every row that the catalog has of the schema.
    const state = async () => JSON.stringify(await database.query(`select
        (select count(*) from ${table('run')}) as runs, (select count(*) from ${table('part_run')}) as tries, (select count(*) from ${table('log')}) as log,
        (select md5(coalesce(string_agg(m::text, ',' order by m.key), '')) from ${table('meta')} m) as meta,
        (select md5(coalesce(string_agg(n::text, ',' order by n.uid), '')) from ${table('snippet')} n) as snippets,
        (select md5(coalesce(string_agg(c.oid::text || ':' || c.xmin::text, ',' order by c.oid), '')) from pg_class c where c.relnamespace = to_regnamespace($1)) as relations,
        (select md5(coalesce(string_agg(a.attrelid::text || ':' || a.attnum::text || ':' || a.xmin::text, ',' order by a.attrelid, a.attnum), ''))
            from pg_attribute a join pg_class c on c.oid = a.attrelid where c.relnamespace = to_regnamespace($1)) as columns,
        (select md5(coalesce(string_agg(f.oid::text || ':' || f.xmin::text, ',' order by f.oid), '')) from pg_proc f where f.pronamespace = to_regnamespace($1)) as routines`,
    [quoted(schema)]));
    const before = await state();
    const [{ last }] = await database.query(`select coalesce(max(id), 0) as last from ${table('part_run')}`);
    const { notices, failure } = await runOn(database, script, schema, prefix, { ...more, [DRY_RUN_PARAMETER]: 'yes' });
    const changed = await state() !== before;
    // A script with phases says a line for a part in each of its phases, so a part can be named twice: once is enough here.
    const said = (words: string) => [...new Set(notices.flatMap(notice => {
        const at = notice.indexOf(`: ${words}`);
        return at > 0 && notice.includes(', part ') ? [notice.slice(0, at)] : [];
    }))];
    const [wouldRun, tried, leftOut] = [said('would run'), said('would be tried'), said('would be left out')];
    return {
        wouldRun, tried, leftOut,
        async problems(options = {}) {
            // A ledger of an older format: a run brings it to the format of the script first, and a dry run, which
            // writes nothing, says that it cannot tell what comes after that. There is nothing to hold.
            if (notices.some(notice => notice.includes('Dry run: the ledger of this database has the format '))) {
                return [];
            }
            if (failure) {
                return [`the dry run before the run failed: ${failure.label}: ${failure.message}`];
            }
            const records = await database.query(`select distinct snippet_name, part, state from ${table('part_run')} where id > $1 and state in ('done', 'skipped') and snippet_uid not like '@%'`, [last]);
            const labels = (state: string) => records.filter(record => record.state === state).map(record => `${String(record.snippet_name)}, part ${String(record.part)}`).sort();
            const [ran, skipped] = [labels('done'), labels('skipped')];
            const announced = new Set([...wouldRun, ...tried, ...(options.rowsOnTheWay ? leftOut : [])]);
            return [
                ...(changed ? ['the dry run before the run changed the database'] : []),
                ...ran.filter(each => !announced.has(each)).map(each => `${each} ran, and the dry run before did not say that it would`),
                ...wouldRun.filter(each => !ran.includes(each) && !(options.rowsOnTheWay && skipped.includes(each))).map(each => `the dry run said that ${each} would run, and it did not`),
            ];
        },
    };
}

/** What a second run did: the steps that ran, the replaceable objects that changed. A repeatable script does neither. */
export interface SecondRun {
    steps: string[];
    objects: string[];
    failure?: RunResult['failure'];
}

export async function secondRun(database: Database, script: string, schema: string, prefix: string): Promise<SecondRun> {
    const table = `${quoted(schema)}.${quoted(`${prefix}part_run`)}`;
    const [{ last }] = await database.query(`select coalesce(max(id), 0) as last from ${table}`);
    // A script decides a condition once for a database, so a plain second run would leave out what the first one left
    // out. The proof asks every condition again: a part whose condition has become true by a later part of the same
    // script would run with the next release, or by the word of a person, and a script must be repeatable there too.
    const { notices, failure } = await runOn(database, script, schema, prefix, { [DECIDE_AGAIN_PARAMETER]: 'yes' });
    // A part whose condition is still false is recorded as skipped again; it ran no statement. Objects are in the notices.
    const steps = await database.query(`select snippet_name, part, state from ${table} where id > $1 and state <> 'skipped' and snippet_uid not like '@%' order by id`, [last]);
    return {
        steps: steps.map(step => `${String(step.snippet_name)}, part ${String(step.part)}: ${String(step.state)}`),
        objects: notices.filter(notice => /^(view|function|procedure|trigger) .+: (created|replaced|dropped)/.test(notice)),
        failure,
    };
}

/** The snippets and parts that the last run applied, as the ledger records them; not the install and not the objects. */
export async function applied(database: Database, schema: string, prefix: string): Promise<{ snippets: number, parts: number }> {
    const [row] = await database.query(`select count(distinct snippet_uid)::integer as snippets, count(distinct (snippet_uid, part))::integer as parts ` +
        `from ${quoted(schema)}.${quoted(`${prefix}part_run`)} where run_id = (select max(id) from ${quoted(schema)}.${quoted(`${prefix}run`)}) and state = 'done' ` +
        // The install and the replaceable objects are recorded under uids of the script, which start with @.
        `and snippet_uid not like '@%'`);
    return { snippets: Number(row.snippets), parts: Number(row.parts) };
}

/** What a run took away before a part, to bring back what `schema/` has at its end. */
export interface TakenAway {
    snippet: string;
    part: string;
    what: 'views' | 'functions and procedures';
    /** The names, with commas between them, as the ledger records them. */
    names: string;
}

/**
 * The views, functions and procedures that the last run dropped before a part, because they used a column that the
 * part drops or gives another type. An application that runs during that run misses them until its end.
 */
export async function takenAway(database: Database, schema: string, prefix: string): Promise<TakenAway[]> {
    const rows = await database.query(`select snippet_name, part, event, message from ${quoted(schema)}.${quoted(`${prefix}log`)} ` +
        `where run_id = (select max(id) from ${quoted(schema)}.${quoted(`${prefix}run`)}) and event in ('views dropped', 'routines dropped') order by id`);
    return rows.map(row => ({
        snippet: String(row.snippet_name), part: String(row.part), what: row.event === 'views dropped' ? 'views' : 'functions and procedures', names: String(row.message),
    }));
}
