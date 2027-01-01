import * as fs from 'node:fs';
import { loadModule } from 'libpg-query';
import pg from 'pg';
import { afterAll, beforeAll } from 'vitest';
import type { Database, SchemaModel } from '@openbrod/migace-core';
import { type Execute, loadStatements, PostgresqlSchemaReader, runScript, startTemporaryServer, type TemporaryServer } from '@openbrod/migace-postgresql';
import { statementsOf } from '../../generators/postgresql/schema-folder.js';
import { BOOKSHOP_DUMP } from '../script/proof-support.js';

/** The statements of the baseline 1.0.0 of the bookshop: the dump with its ledger and its rows. PostgreSQL's parser splits them once it is loaded. */
async function release100() {
    await loadModule();
    return statementsOf(fs.readFileSync(BOOKSHOP_DUMP, 'utf8')).map(statement => ({ ...statement, file: '1.0.0.sql' }));
}

/** The parameters of a run of the bookshop: its schema. */
/** The tests run on databases that they made themselves, and many of them install: every run may. */
export const RUN_PARAMETERS = { schema: 'public', install: 'yes' };

/**
 * The step of a test that ends a run after each of its statements in turn. On Windows in the workflow a database
 * takes several times as long to make as elsewhere, and such a test came to its limit of ten minutes when the script
 * got a few statements more: there every third statement is taken. Linux and macOS take each.
 */
export const EVERY_STATEMENT = process.platform === 'win32' ? 3 : 1;

type Row = Record<string, unknown>;

/** A database of the interface of `core/` over a connection of the PostgreSQL driver. A server database is not dumped here. */
export function serverDatabase(client: pg.Client): Database {
    return {
        send: (sql, onNotice) => executeOn(client)(sql, onNotice ?? (() => undefined)),
        query: async (sql, parameters) => (await client.query(sql, parameters)).rows,
        load: async sql => {
            await client.query(sql);
        },
        dump: () => Promise.reject(new Error('A database of the server tests is not dumped.')),
        close: () => client.end(),
    };
}

/** Sends the statements of a runner over a connection of the PostgreSQL driver. */
export function executeOn(client: pg.Client): Execute {
    return async (sql, onNotice) => {
        const listener = (notice: { message?: string }) => onNotice(notice.message ?? '');
        client.on('notice', listener);
        try {
            return (await client.query(sql)).rows;
        } finally {
            client.off('notice', listener);
        }
    };
}

/**
 * One real PostgreSQL server for a test file. Every call of `bookshop` gives a new database:
 * a copy of a prepared one that holds the bookshop of release 1.0.0.
 */
export function useServer() {
    let server: TemporaryServer;
    let count = 0;
    const clients: pg.Client[] = [];

    beforeAll(async () => {
        server = await startTemporaryServer();
        await server.createDatabase('bookshop_1_0_0');
        const client = new pg.Client(server.connection('bookshop_1_0_0'));
        await client.connect();
        // The baseline is loaded as the proof loop loads it, through the interface of the databases. The dump of PGlite 18
        // sets transaction_timeout, which PostgreSQL knows since 17; psql would only warn, the loader stops.
        const [{ major }] = (await client.query("select current_setting('server_version_num')::integer / 10000 as major")).rows;
        await loadStatements(serverDatabase(client), (await release100()).filter(statement => major >= 17 || !/^SET transaction_timeout\b/i.test(statement.sql)));
        await client.end();
    });

    afterAll(async () => {
        await Promise.all(clients.map(client => client.end().catch(() => undefined)));
        await server?.stop();
    });

    const connect = async (database: string, user?: string): Promise<pg.Client> => {
        const client = new pg.Client({ ...server.connection(database), ...(user ? { user } : {}) });
        // A session that the server ends reports an error on the connection. The tests that end sessions expect it.
        client.on('error', () => undefined);
        await client.connect();
        clients.push(client);
        return client;
    };

    return {
        server: () => server,
        /** A new database with the bookshop of release 1.0.0. Returns its name. */
        bookshop: async (): Promise<string> => {
            const name = `bookshop_${++count}`;
            await server.createDatabase(name, 'bookshop_1_0_0');
            return name;
        },
        connect,
        /** Runs a script with the reference runner on a connection of its own. Returns the notices; a run that fails leaves them in `notices`. */
        run: async (database: string, script: string, parameters: Record<string, string> = {}, notices: string[] = []): Promise<string[]> => {
            const client = await connect(database);
            try {
                await runScript(script, executeOn(client), { parameters: { ...RUN_PARAMETERS, ...parameters }, onNotice: notice => notices.push(notice) });
            } finally {
                await client.end();
            }
            return notices;
        },
        rows: async (database: string, sql: string): Promise<Row[]> => {
            const client = await connect(database);
            try {
                return (await client.query(sql)).rows;
            } finally {
                await client.end();
            }
        },
        model: async (database: string): Promise<SchemaModel> => {
            const client = await connect(database);
            try {
                return await new PostgresqlSchemaReader(async (sql, parameters) => (await client.query(sql, parameters)).rows, { schema: 'public' }).read();
            } finally {
                await client.end();
            }
        },
    };
}

/** What the ledger says about the parts, without times and numbers of runs. */
export const LEDGER = 'select snippet_name, part, step, steps, state, sql, checksum, error_message from mig_part_run order by id';
