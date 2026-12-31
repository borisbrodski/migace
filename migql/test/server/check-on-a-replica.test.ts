import { spawnSync } from 'node:child_process';
import * as fs from 'node:fs';
import * as path from 'node:path';
import pg from 'pg';
import { afterAll, beforeAll, describe, expect, test } from 'vitest';
import { describeScript, fingerprintOf, type Replica, runScript, type ScriptAbout, startTemporaryServer, type TemporaryServer } from '@openbrod/migace-postgresql';
import { temporaryFolder } from '../../../tools/testing/temporary-folder.js';
import { folderWith } from '../plan/project-folder.js';
import { scriptWith } from '../script/support.js';
import { hasJdk, programArguments } from './java-program.js';
import { executeOn } from './support.js';

/**
 * M7.31-AC-06: the start check on a replica that is behind its primary. The play of the tester of 31 December: the
 * replay of the replica is paused, the primary is upgraded, and the check of the new release is made on the replica.
 * Before, it said to run the migration script of this build first, which had run already and cannot run on a replica.
 */

let primary: TemporaryServer;
let replica: Replica;

beforeAll(async () => {
    primary = await startTemporaryServer();
    await primary.createDatabase('shop');
    replica = await primary.replica();
}, 240_000);

afterAll(async () => {
    await replica?.stop();
    await primary?.stop();
});

const TABLES = 'create table customer (id bigint primary key, name varchar(100));\n';
const FIRST = { '20260301-0900-first': ['uid: UIDA', 'parts:', '  - p:', '      do: alter table customer add column seen integer'] };

/** A script with its fingerprint file next to it, as a build writes them. */
async function built(snippets: Record<string, string[]>, tables: string, about: ScriptAbout): Promise<{ file: string, script: string, fingerprint: string }> {
    const script = describeScript(await scriptWith(snippets, { schemaFolder: folderWith({ '10-tables.sql': tables }) }), about);
    const folder = temporaryFolder('migace-replica-');
    const fingerprint = fingerprintOf(script)!;
    fs.writeFileSync(path.join(folder, 'migration-script-pg.sql'), script);
    fs.writeFileSync(path.join(folder, 'migration-script-pg.json'),
        `${JSON.stringify({ fingerprint, release: about.release, script: 'migration-script-pg.sql', 'ledger-prefix': 'mig_', format: 3 }, undefined, 2)}\n`);
    return { file: path.join(folder, 'migration-script-pg.sql'), script, fingerprint };
}

async function onThePrimary(script: string): Promise<void> {
    const client = new pg.Client(primary.connection('shop'));
    await client.connect();
    try {
        await runScript(script, executeOn(client), { parameters: { schema: 'public', install: 'yes' } });
    } finally {
        await client.end();
    }
}

/** The start check of a build, made by the runner as a program on one of the two servers. */
function check(server: TemporaryServer, file: string) {
    const result = spawnSync('java', programArguments(server.connection('shop'), 'shop', ['--check', file]), { encoding: 'utf8' });
    return { code: result.status, out: result.stdout.trim(), err: result.stderr.trim() };
}

describe.skipIf(!hasJdk)('The start check on a replica', () => {
    test('that is behind says before anything else that the server is a replica and may be behind; when it has caught up, the same check passes', async () => {
        // A database says which of two releases is the newer one when it names the releases before its own.
        const older = await built({}, TABLES, { release: '1.4.0', releases: [{ release: '1.3.0', fingerprint: `s1:${'c'.repeat(64)}` }] });
        const newer = await built(FIRST, TABLES.replace('name varchar(100)', 'name varchar(100), seen integer'), { release: '1.5.0', releases: [{ release: '1.4.0', fingerprint: older.fingerprint }] });
        await onThePrimary(older.script);
        await replica.catchUp();
        // A replica that holds the fingerprint of the build: nothing changes.
        expect(check(replica, older.file)).toEqual({ code: 0, out: `The schema "public" is up to date: ${older.fingerprint}.`, err: '' });

        await replica.holdBack();
        await onThePrimary(newer.script);
        const behind = check(replica, newer.file);
        const onPrimary = check(primary, newer.file);

        expect(onPrimary).toEqual({ code: 0, out: `The schema "public" is up to date: ${newer.fingerprint}.`, err: '' });
        expect(behind.code).toBe(1);
        expect(behind.err).toMatch(new RegExp('^This server is a replica: it only reads, and it may be behind its primary\\. The migration script cannot run here\\. '
            + 'Wait until the replica has caught up, or look at the primary\\. What the replica holds now: '
            + `This database is at release 1\\.4\\.0 \\(${older.fingerprint}\\), migrated on \\d{4}-\\d\\d-\\d\\d\\. This build is release 1\\.5\\.0 \\(${newer.fingerprint}\\), which is newer\\. `
            + 'Run the migration script of this build first\\.$'));

        await replica.catchUp();
        expect(check(replica, newer.file)).toEqual({ code: 0, out: `The schema "public" is up to date: ${newer.fingerprint}.`, err: '' });
    });
});

test.skipIf(hasJdk)('No JDK found: the test of the start check on a replica is left out', () => undefined);
