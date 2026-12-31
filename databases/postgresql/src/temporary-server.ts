import { type ChildProcess, execFile, spawn } from 'node:child_process';
import * as fs from 'node:fs';
import * as net from 'node:net';
import * as os from 'node:os';
import * as path from 'node:path';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import pg from 'pg';
import { findPostgresql, type Installation } from './installation.js';


const WATCHDOG = fileURLToPath(new URL('../watchdog/server-watchdog.mjs', import.meta.url));
const USER = 'postgres';

export interface TemporaryServerOptions {
    /** A folder with `initdb`, `pg_ctl` and `postgres`, directly or in `bin`. Default: the PostgreSQL that is installed on this computer. */
    binaries?: string;
    /** The port. Default: a free one. */
    port?: number;
    /** The user id of this process. Only tests give it. */
    userId?: number;
}

export interface Connection {
    host: string;
    port: number;
    user: string;
    database: string;
}

/** A PostgreSQL server that runs as a child process, in a folder of its own, for as long as this process wants it. */
export interface TemporaryServer {
    readonly host: string;
    readonly port: number;
    /** The process number of the server. */
    readonly pid: number;
    readonly dataFolder: string;
    /** The installed PostgreSQL that the server runs. */
    readonly installation: Installation;
    /** What is needed to connect to a database of the server. The user is a superuser and needs no password. */
    connection(database?: string): Connection;
    /** Creates a database, empty or as a copy of another one. Nobody may be connected to the other one meanwhile. */
    createDatabase(name: string, copyOf?: string): Promise<void>;
    /**
     * Starts a second server that follows this one: a streaming replica, with every database of this server. It only
     * reads. Like the server, it ends when `stop` is called and when this process ends.
     */
    replica(): Promise<Replica>;
    /** Ends the server and removes its folder. */
    stop(): Promise<void>;
}

/** A server that follows another one and only reads. A test can hold it back, so that it is behind its primary. */
export interface Replica extends TemporaryServer {
    /** Stops applying what the primary sends: the replica stays at the state that it has, while the primary goes on. */
    holdBack(): Promise<void>;
    /** Applies again, and returns when the replica has everything that the primary had at this call. */
    catchUp(): Promise<void>;
}

/**
 * Starts a PostgreSQL server from binaries, without Docker. It accepts connections from this computer only.
 * The server ends when `stop` is called, and also when this process ends without calling it.
 */
export async function startTemporaryServer(options: TemporaryServerOptions = {}): Promise<TemporaryServer> {
    if ((options.userId ?? process.getuid?.()) === 0) {
        throw new Error('PostgreSQL refuses to run as the user root. Start the build as another user.');
    }
    const installation = options.binaries === undefined ? findPostgresql() : findPostgresql(undefined, options.binaries);
    return startedIn(installation, options.port ?? await freePort(),
        dataFolder => promisify(execFile)(programOf(installation, 'initdb'), ['-D', dataFolder, '-U', USER, '-A', 'trust', '-E', 'UTF8', '--locale=C', '--no-sync']));
}

const HOST = '127.0.0.1';
/** How long a replica may take to pause or to catch up, in milliseconds: a computer of the workflow can wait seconds for its disk. */
const WAIT_FOR_A_REPLICA = 60_000;

function programOf(installation: Installation, name: string): string {
    return path.join(installation.bin, process.platform === 'win32' ? `${name}.exe` : name);
}

/** Makes a data folder, lets `fill` write a cluster into it, and starts a server on it. Nothing stays behind when that fails. */
async function startedIn(installation: Installation, port: number, fill: (dataFolder: string) => Promise<unknown>): Promise<TemporaryServer> {
    const dataFolder = fs.mkdtempSync(path.join(os.tmpdir(), 'migace-postgresql-'));
    let watchdog: ChildProcess | undefined;
    try {
        await fill(dataFolder);
        // Detached: on Windows the system ends the children of a process together with it, and the watchdog
        // would be gone before it could stop the server. It still ends by itself when this process ends.
        watchdog = spawn(process.execPath, [WATCHDOG, programOf(installation, 'pg_ctl'), dataFolder, String(port)],
            { stdio: ['pipe', 'pipe', 'inherit'], detached: true, windowsHide: true });
        const pid = await untilReady(watchdog, port);
        return temporaryServer(watchdog, pid, port, dataFolder, installation);
    } catch (error) {
        watchdog?.stdin?.end();
        fs.rmSync(dataFolder, { recursive: true, force: true });
        throw error;
    }
}

function temporaryServer(watchdog: ChildProcess, pid: number, port: number, dataFolder: string, installation: Installation): TemporaryServer {
    const host = HOST;
    const connection = (database = 'postgres'): Connection => ({ host, port, user: USER, database });
    const ended = new Promise<void>(resolve => watchdog.once('exit', () => resolve()));
    const asked = async (of: Connection, sql: string): Promise<Array<Record<string, unknown>>> => {
        const client = new pg.Client(of);
        await client.connect();
        try {
            return (await client.query(sql)).rows;
        } finally {
            await client.end();
        }
    };
    return {
        host, port, pid, dataFolder, installation, connection,
        async createDatabase(name, copyOf) {
            await asked(connection(), `create database ${quoted(name)}${copyOf ? ` template ${quoted(copyOf)}` : ''}`);
        },
        async replica() {
            // A copy of the cluster as it is now, with the settings of a standby that follows this server (-R). The
            // server lets a user of this computer take it: initdb writes that rule with "-A trust".
            const follower = await startedIn(installation, await freePort(), folder => promisify(execFile)(programOf(installation, 'pg_basebackup'),
                ['-D', folder, '-R', '-X', 'stream', '-c', 'fast', '-h', host, '-p', String(port), '-U', USER, '--no-sync']));
            return {
                ...follower,
                async holdBack() {
                    // The pause is asked for, and it holds a moment later: a change that the primary makes before that would still arrive.
                    await asked(follower.connection(), 'select pg_wal_replay_pause()');
                    const deadline = Date.now() + WAIT_FOR_A_REPLICA;
                    while ((await asked(follower.connection(), 'select pg_get_wal_replay_pause_state() as state'))[0].state !== 'paused') {
                        if (Date.now() > deadline) {
                            throw new Error(`The replica on port ${follower.port} did not pause within a minute.`);
                        }
                        await new Promise(resolve => setTimeout(resolve, 20));
                    }
                },
                async catchUp() {
                    const [{ at }] = await asked(connection(), 'select pg_current_wal_lsn()::text as at');
                    await asked(follower.connection(), 'select pg_wal_replay_resume()');
                    const deadline = Date.now() + WAIT_FOR_A_REPLICA;
                    while (!(await asked(follower.connection(), `select coalesce(pg_last_wal_replay_lsn() >= '${String(at)}'::pg_lsn, false) as there`))[0].there) {
                        if (Date.now() > deadline) {
                            throw new Error(`The replica on port ${follower.port} did not catch up with its primary within a minute.`);
                        }
                        await new Promise(resolve => setTimeout(resolve, 50));
                    }
                },
            };
        },
        async stop() {
            // The watchdog stops the server when its input ends.
            watchdog.stdin?.end();
            await ended;
        },
    };
}

function quoted(name: string): string {
    return `"${name.replace(/"/g, '""')}"`;
}

function freePort(): Promise<number> {
    return new Promise((resolve, reject) => {
        const probe = net.createServer();
        probe.once('error', reject);
        probe.listen(0, '127.0.0.1', () => {
            const { port } = probe.address() as net.AddressInfo;
            probe.close(() => resolve(port));
        });
    });
}

/** Waits until the server accepts connections. Returns its process number. */
async function untilReady(watchdog: ChildProcess, port: number): Promise<number> {
    let log = '';
    let exited = false;
    watchdog.stdout?.on('data', data => { log += String(data); });
    watchdog.once('exit', () => { exited = true; });
    const deadline = Date.now() + 50_000;
    for (;;) {
        if (Date.now() > deadline) {
            watchdog.stdin?.end();
            throw new Error(`PostgreSQL did not accept connections on port ${port} within 50 seconds:\n${log.trim()}`);
        }
        if (exited) {
            throw new Error(/could not bind|Address already in use|could not create any TCP\/IP sockets/.test(log)
                ? `PostgreSQL could not start on port ${port}: the port is taken.`
                : `PostgreSQL could not start:\n${log.split('\n').slice(1).join('\n').trim()}`);
        }
        // The time limit matters when something else owns the port: it accepts the connection and never answers.
        const client = new pg.Client({ host: '127.0.0.1', port, user: USER, database: 'postgres', connectionTimeoutMillis: 500 });
        try {
            await client.connect();
            await client.end();
            return (JSON.parse(log.split('\n')[0]) as { pid: number }).pid;
        } catch {
            await client.end().catch(() => undefined);
            await new Promise(resolve => setTimeout(resolve, 50));
        }
    }
}
