import type { Database, SchemaNames, SchemaObjects, Table } from '@openbrod/migace-core';
import { readNames, readObjects } from './names.js';
import { PostgresqlSchemaReader } from './schema-reader.js';

/** A statement of a part, with the columns, as `table.column`, that it drops or gives another type. */
export interface StepToRun {
    sql: string;
    columns?: string[];
    /** Native SQL of a project that reads a backslash in an ordinary text as an escape (`standard_conforming_strings` is `off`): the statement is read so. */
    strings?: 'off';
}

/**
 * A part of a snippet for a run that only wants to know the names: its statements, its condition as SQL, and the
 * snippet and name under which a later condition `ran` finds it. With `model`, the name of a table: the run also
 * says what that table has before the part. Or why the part is not run here.
 */
export type PartToRun = { steps: StepToRun[], when?: string, ran?: { uid: string, part: string }, model?: string } | { skipped: string };

/** A name that PostgreSQL did not find: a table, a column or a constraint, with its table where PostgreSQL names it, an index or a sequence. */
export interface MissingName {
    kind: 'table' | 'column' | 'index' | 'constraint' | 'sequence';
    name: string;
    table?: string;
}

/**
 * Why a part did not run: what PostgreSQL said, or why the part is not run here. With the name that PostgreSQL missed,
 * when that is why, and with the place that PostgreSQL names: the statement of the part, counted from 0, and the
 * character of that statement, counted from 1.
 */
export interface Failure {
    message: string;
    missing?: MissingName;
    at?: { step: number, position: number };
    /** Set when PostgreSQL refuses the statement because it stands in a transaction, as every part of such a run does: a run of the script does not fail there. */
    transaction?: true;
}

export interface PartsRun {
    /** The part at which the run stopped: it failed, or it is not run here. */
    stopped?: { part: number } & Failure;
    /**
     * The parts whose condition asks for rows. The database of an editor has none, so the condition has no answer. In
     * the snippet of the editor such a part is run as one that runs, so that its names are checked, and then taken
     * back: what it changes is not there for the parts behind it. Before that snippet it is not run.
     */
    undecided: number[];
    /** The parts of `undecided` that failed when they were run. Such a failure is of that part alone: the run goes on. */
    failed: Array<{ part: number } & Failure>;
    /** The parts whose condition asks for the structure, and that the state answers with no: they are left out. */
    leftOut: number[];
}

export interface StatesOfParts extends PartsRun {
    /**
     * The names that each part meets, by the index of the part. Behind the part that stopped the run they are those
     * before that part: nothing later is known.
     */
    before: SchemaNames[];
    /** The constraints, indexes and sequences that each part meets, by the index of the part, as `before` has the names. */
    objects: SchemaObjects[];
    /** The names behind the last part, when the run came to its end. */
    after?: SchemaNames;
    /** What else the schema has behind the last part, when the run came to its end. */
    objectsAfter?: SchemaObjects;
    /**
     * For every part that names a table with `model` and that the run reached: that table as it is before the part,
     * with its columns, constraints and indexes, or nothing where the schema has no such table.
     */
    models: Array<{ part: number, table?: Table }>;
}

/**
 * A database that lives in a thread of its own and makes the whole run of the parts of a snippet there. An answer of
 * such a database waits for the thread that asked, so a run that asks for every statement is as slow as that thread is busy.
 */
export interface DatabaseInAThread extends Database {
    statesOfPartsThere(schema: string, ledgerPrefix: string, parts: PartToRun[]): Promise<StatesOfParts>;
}

function runsThere(database: Database): database is DatabaseInAThread {
    return 'statesOfPartsThere' in database;
}

const UNDEFINED_TABLE = '42P01';
const UNDEFINED_COLUMN = '42703';
const UNDEFINED_OBJECT = '42704';
/** The classes of the errors about a transaction: a statement that cannot run in one, and one that ends it. */
const OF_A_TRANSACTION = /^(?:25|2D)/;
/** The schema with what a run for names records: nothing of it is in the names of the schema of the project. */
const OWN_SCHEMA = 'migace_editor';

const quoted = (name: string) => `"${name.replace(/"/g, '""')}"`;
const literal = (text: string) => `'${text.replace(/'/g, "''")}'`;

/**
 * Makes a database ready for runs that want the names: the schema of the project is the schema of the session, and
 * the questions of a condition have their answers. `ran` knows the parts that the ledger has as done and the parts
 * that such a run recorded. `has_rows` has no answer: the database has no rows. A database that was restored from
 * its files needs this again, because the functions belong to the session.
 */
export async function openForNames(database: Database, schema: string, ledgerPrefix: string): Promise<void> {
    const ledger = `${quoted(schema)}.${quoted(`${ledgerPrefix}part_run`)}`;
    await database.send(`
        set search_path to ${quoted(schema)};
        set client_min_messages to warning;
        create schema if not exists ${OWN_SCHEMA};
        create table if not exists ${OWN_SCHEMA}.ran (uid text not null, part text not null);
        create or replace function pg_temp.migace_has_rows(p_table text) returns boolean language sql as 'select null::boolean';
        create or replace function pg_temp.migace_ran(p_uid text, p_names text[]) returns boolean language plpgsql as $migace$
        declare
            v_done boolean := false;
        begin
            if to_regclass(${literal(ledger)}) is not null then
                execute 'select exists (select 1 from ${ledger} r where r.snippet_uid = $1 and r.part = any($2) and r.state = ''done'' and r.step = r.steps)'
                    into v_done using p_uid, p_names;
            end if;
            return v_done or exists (select 1 from ${OWN_SCHEMA}.ran n where n.uid = p_uid and n.part = any(p_names));
        end
        $migace$;
    `);
}

/**
 * The parts that the ledger of a database has as done, by the `uid` of their snippet: those whose last step ran.
 * A snippet that came with the install never runs, so all its parts count: `all`. A database without a ledger has none.
 */
export async function doneParts(database: Database, schema: string, ledgerPrefix: string): Promise<Map<string, Set<string> | 'all'>> {
    const table = (name: string) => `${quoted(schema)}.${quoted(`${ledgerPrefix}${name}`)}`;
    const done = new Map<string, Set<string> | 'all'>();
    if ((await database.query('select to_regclass($1) is not null as found', [table('part_run')]))[0].found !== true) {
        return done;
    }
    for (const row of await database.query(`select distinct snippet_uid, part from ${table('part_run')} where state = 'done' and step = steps`)) {
        const parts = done.get(String(row.snippet_uid));
        done.set(String(row.snippet_uid), (parts instanceof Set ? parts : new Set<string>()).add(String(row.part)));
    }
    for (const row of await database.query(`select uid from ${table('snippet')} where state = 'included'`)) {
        done.set(String(row.uid), 'all');
    }
    return done;
}

/**
 * Runs parts for good, in their order: the parts before a snippet, on a database that `openForNames` made ready.
 * The run ends at the first part that fails or is not run here; what the parts before it did stays.
 */
export async function runParts(database: Database, schema: string, ledgerPrefix: string, parts: PartToRun[]): Promise<PartsRun> {
    const undecided: number[] = [];
    const leftOut: number[] = [];
    for (const [index, part] of parts.entries()) {
        await database.send('begin');
        const outcome = await runPart(database, schema, part);
        await database.send(typeof outcome === 'object' ? 'rollback' : 'commit');
        if (typeof outcome === 'object') {
            return { undecided, failed: [], leftOut, stopped: { part: index, ...outcome } };
        }
        if (outcome === 'undecided') {
            undecided.push(index);
        } else if (outcome === 'left out') {
            leftOut.push(index);
        }
    }
    return { undecided, failed: [], leftOut };
}

/**
 * Runs the parts of a snippet on a database that is at the state before the snippet, and reads the names before each
 * part. The parts run in one transaction that is taken back at the end: the database is afterwards as it was, and the
 * next run starts from the same state. The run stops at the first part that fails or is not run; what the parts
 * behind it would meet is not known.
 *
 * A part whose condition asks for rows is run between a savepoint and the way back to it: its names are checked like
 * those of any part, and what it changes is gone for the parts behind it. When it fails, only that part failed.
 *
 * A statement that cannot run in a transaction, such as an index that is built concurrently, runs in its plain form:
 * the names do not depend on how an index is built.
 */
export async function statesOfParts(database: Database, schema: string, ledgerPrefix: string, parts: PartToRun[]): Promise<StatesOfParts> {
    // A database in a thread of its own makes the whole run there: one call, where this would be one for every statement.
    if (runsThere(database)) {
        return database.statesOfPartsThere(schema, ledgerPrefix, parts);
    }
    const before: SchemaNames[] = [];
    const objects: SchemaObjects[] = [];
    const undecided: number[] = [];
    const failed: PartsRun['failed'] = [];
    const leftOut: number[] = [];
    const models: StatesOfParts['models'] = [];
    let stopped: StatesOfParts['stopped'];
    let after: SchemaNames | undefined;
    let objectsAfter: SchemaObjects | undefined;
    await database.send('begin');
    try {
        // The names are read again only behind a part that can have changed them.
        let names: SchemaNames | undefined;
        let met: SchemaObjects | undefined;
        for (const [index, part] of parts.entries()) {
            names ??= await readNames(database, schema, ledgerPrefix);
            met ??= await readObjects(database, schema, ledgerPrefix);
            before.push(names);
            objects.push(met);
            if (stopped) {
                continue;
            }
            if (!('skipped' in part) && part.model !== undefined) {
                const model = await new PostgresqlSchemaReader((sql, parameters) => database.query(sql, parameters), { schema, ledgerPrefix }).read();
                const table = model.tables.find(each => each.name === part.model);
                models.push({ part: index, ...(table ? { table } : {}) });
            }
            const outcome = await runPart(database, schema, part);
            if (typeof outcome === 'object') {
                stopped = { part: index, ...outcome };
            } else if (outcome === 'undecided') {
                undecided.push(index);
                await database.send('savepoint migace_undecided');
                const tried = await runPart(database, schema, { ...part, when: undefined });
                await database.send('rollback to savepoint migace_undecided');
                await database.send('release savepoint migace_undecided');
                if (typeof tried === 'object') {
                    failed.push({ part: index, ...tried });
                }
            } else if (outcome === 'left out') {
                leftOut.push(index);
            } else if (outcome === 'ran' && !('skipped' in part) && !part.steps.every(step => onlyChangesRows(step.sql))) {
                names = undefined;
                met = undefined;
            }
        }
        // Behind a run that stopped, these are the names before the part that stopped it, and nobody takes them.
        after = names ?? await readNames(database, schema, ledgerPrefix);
        objectsAfter = met ?? await readObjects(database, schema, ledgerPrefix);
    } finally {
        await database.send('rollback');
    }
    return { before, objects, undecided, failed, leftOut, models, ...(stopped ? { stopped } : { after, objectsAfter }) };
}

type Outcome = 'ran' | 'left out' | 'undecided' | Failure;

/** Runs one part in the transaction of the caller. After a failure the transaction takes nothing more. */
async function runPart(database: Database, schema: string, part: PartToRun): Promise<Outcome> {
    if ('skipped' in part) {
        return { message: part.skipped };
    }
    let sending: number | undefined;
    try {
        if (part.when !== undefined) {
            const [{ holds }] = await database.send(`select (${part.when}) as holds`);
            if (holds !== true) {
                return holds === false ? 'left out' : 'undecided';
            }
        }
        for (const [index, step] of part.steps.entries()) {
            for (const column of step.columns ?? []) {
                await clearUsersOf(database, schema, column);
            }
            // The old reading holds for this statement alone. PostgreSQL would warn at every backslash; the checks of the project have said it.
            if (step.strings) {
                await database.send(`set local standard_conforming_strings = ${step.strings}; set local escape_string_warning = off`);
            }
            // PostgreSQL counts the characters of what it was sent: of another form than the written one, the place says nothing.
            sending = inATransaction(step.sql) === step.sql ? index : undefined;
            await database.send(inATransaction(step.sql));
            if (step.strings) {
                await database.send('set local standard_conforming_strings = on');
            }
        }
        if (part.ran) {
            await database.query(`insert into ${OWN_SCHEMA}.ran (uid, part) values ($1, $2)`, [part.ran.uid, part.ran.part]);
        }
        return 'ran';
    } catch (error) {
        const missing = missingName(error);
        const position = Number((error as { position?: string }).position);
        return {
            message: (error as Error).message, ...(missing ? { missing } : {}), ...(sending !== undefined && position > 0 ? { at: { step: sending, position } } : {}),
            ...(OF_A_TRANSACTION.test((error as { code?: string }).code ?? '') ? { transaction: true as const } : {}),
        };
    }
}

/**
 * Drops the views that use a column, and the functions and procedures whose body PostgreSQL ties to it, with what is
 * built on them: a run takes them away before the step that drops the column or gives it another type. A materialized
 * view stays, as in a run, where the step then fails.
 */
async function clearUsersOf(database: Database, schema: string, column: string): Promise<void> {
    const dot = column.indexOf('.');
    const users = await database.query(`
        with place as (
            select c.oid as relation, a.attnum from pg_class c join pg_namespace n on n.oid = c.relnamespace join pg_attribute a on a.attrelid = c.oid
            where n.nspname = $1 and c.relname = $2 and a.attname = $3 and a.attnum > 0 and not a.attisdropped
        )
        select 'view' as kind, v.oid::regclass::text as name from place p
        join pg_depend d on d.refclassid = 'pg_class'::regclass and d.refobjid = p.relation and d.refobjsubid = p.attnum and d.classid = 'pg_rewrite'::regclass
        join pg_rewrite r on r.oid = d.objid join pg_class v on v.oid = r.ev_class and v.relkind = 'v' and v.oid <> p.relation
        union
        select 'routine', f.oid::regprocedure::text from place p
        join pg_depend d on d.refclassid = 'pg_class'::regclass and d.refobjid = p.relation and d.refobjsubid = p.attnum and d.classid = 'pg_proc'::regclass
        join pg_proc f on f.oid = d.objid`, [schema, column.slice(0, dot), column.slice(dot + 1)]) as Array<{ kind: string, name: string }>;
    for (const user of users) {
        await database.send(`drop ${user.kind} if exists ${user.name} cascade`);
    }
}

/**
 * Whether a statement leaves the tables and columns as they are: an insert, an update or a delete. A query can call a
 * function that does anything, so it does not count.
 */
function onlyChangesRows(statement: string): boolean {
    return /^\s*(?:insert|update|delete)\s/i.test(statement);
}

/** The statement in the form that a transaction takes: an index is built and dropped without "concurrently". */
function inATransaction(statement: string): string {
    return statement.replace(/^(\s*(?:create\s+(?:unique\s+)?index|drop\s+index)\s+)concurrently\s+/i, '$1');
}

/** The table or the column that PostgreSQL did not find, read from its error. */
function missingName(error: unknown): MissingName | undefined {
    const { code, message } = error as { code?: string, message?: string };
    if (code === UNDEFINED_TABLE) {
        const sequence = /^sequence "(.+)" does not exist$/.exec(message ?? '')?.[1];
        if (sequence !== undefined) {
            return { kind: 'sequence', name: sequence };
        }
        const table = /^relation "(.+)" does not exist$/.exec(message ?? '')?.[1];
        return table === undefined ? undefined : { kind: 'table', name: table };
    }
    if (code === UNDEFINED_OBJECT) {
        const index = /^index "(.+)" does not exist$/.exec(message ?? '')?.[1];
        if (index !== undefined) {
            return { kind: 'index', name: index };
        }
        const constraint = /^constraint "(.+)" of relation "(.+)" does not exist$/.exec(message ?? '');
        return constraint ? { kind: 'constraint', name: constraint[1], table: constraint[2] } : undefined;
    }
    if (code !== UNDEFINED_COLUMN) {
        return undefined;
    }
    const ofTable = /^column "(.+)" of relation "(.+)" does not exist$/.exec(message ?? '');
    if (ofTable) {
        return { kind: 'column', name: ofTable[1], table: ofTable[2] };
    }
    // A column behind the name of a table or its alias is written without quotes: column o.totl does not exist.
    const plain = /^column (?:"(.+)"|(?:.+\.)?(.+)) does not exist$/.exec(message ?? '');
    return plain ? { kind: 'column', name: plain[1] ?? plain[2] } : undefined;
}
