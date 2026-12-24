import * as fs from 'node:fs';
import * as path from 'node:path';
import type { Database } from '@openbrod/migace-core';
import { PGLITE } from '@openbrod/migace-postgresql';
import { afterEach, describe, expect, test } from 'vitest';
import { keyOf, SchemaStates } from '../src/schema-states.js';
import { temporaryFolder } from './support.js';

const opened: SchemaStates[] = [];
function states(folder: string, keep?: number): SchemaStates {
    const created = new SchemaStates(PGLITE, folder, keep);
    opened.push(created);
    return created;
}
afterEach(async () => {
    await Promise.all(opened.splice(0).map(each => each.close()));
});

const tables = async (database: Database) => (await database.query("select tablename from pg_tables where schemaname = 'public' order by 1")).map(row => row.tablename);
const building = (sql: string, calls: string[] = []) => async (database: Database) => {
    calls.push(sql);
    await database.send(sql);
    return undefined;
};

// M8.2-AC-02
describe('The states of a schema that an editor keeps', () => {
    test('a state is built once: asked again it is the same database, and nothing is built', async () => {
        const kept = states(temporaryFolder());
        const calls: string[] = [];

        const first = await kept.at(['k1'], building('create table orders (id bigint)', calls));
        const again = await kept.at(['k1'], building('create table never (id bigint)', calls));

        expect('database' in first && first.from).toBe('built');
        expect('database' in again && again.from).toBe('memory');
        expect('database' in again && 'database' in first && again.database === first.database).toBe(true);
        expect(calls).toEqual(['create table orders (id bigint)']);
    });

    test('says whether the state of a key is the one in memory, which costs nothing to ask for', async () => {
        const kept = states(temporaryFolder());
        expect(kept.inMemory('k1')).toBe(false);

        await kept.at(['k1'], building('create table orders (id bigint)'));

        expect([kept.inMemory('k1'), kept.inMemory('k2')]).toEqual([true, false]);
        expect(await tables(kept.memory('k1')!)).toEqual(['orders']);
        expect(kept.memory('k2')).toBeUndefined();
        await kept.close();
        expect(kept.inMemory('k1')).toBe(false);
    });

    test('a second start of the editor finds the state on the disk and does not build it again', async () => {
        const folder = temporaryFolder();
        await states(folder).at(['k1'], building('create table orders (id bigint)'));
        const calls: string[] = [];

        const found = await states(folder).at(['k1'], building('create table never (id bigint)', calls));

        expect('database' in found && found.from).toBe('disk');
        expect(calls).toEqual([]);
        expect('database' in found && await tables(found.database)).toEqual(['orders']);
    });

    test('another state takes the place of the one in memory: one database for a project, and the first comes back from the disk', async () => {
        const kept = states(temporaryFolder());
        const first = await kept.at(['k1'], building('create table orders (id bigint)'));
        const second = await kept.at(['k2'], building('create table customer (id bigint)'));

        const back = await kept.at(['k1'], building('create table never (id bigint)'));

        expect('database' in second && await tables(second.database).catch(() => 'closed')).toBe('closed');
        expect('database' in back && back.from).toBe('disk');
        expect('database' in back && await tables(back.database)).toEqual(['orders']);
        expect('database' in first && await tables(first.database).catch(() => 'closed')).toBe('closed');
    });

    // The owner, 24 December 2026: "we can build the state once for all snippets (on demand) and share them, right?"
    test('a state on the way is the start: the database in memory goes on from it, and the builder is told from which state', async () => {
        const kept = states(temporaryFolder());
        const first = await kept.at(['base'], building('create table orders (id bigint)'));
        const from: number[] = [];

        const second = await kept.at(['base', 'one', 'two'], async (database, start) => {
            from.push(start);
            await database.send('create table customer (id bigint)');
            return undefined;
        });

        expect(from).toEqual([0]);
        expect('database' in second && second.from).toBe('built');
        expect('database' in second && 'database' in first && second.database === first.database).toBe(true);
        expect('database' in second && await tables(second.database)).toEqual(['customer', 'orders']);
        expect([kept.inMemory('base'), kept.inMemory('two')]).toEqual([false, true]);
    });

    test('the furthest state on the way that is on the disk is the start, when none is in memory', async () => {
        const folder = temporaryFolder();
        const before = states(folder);
        await before.at(['base'], building('create table orders (id bigint)'));
        await before.at(['base', 'one'], building('create table customer (id bigint)'));
        await before.close();
        const from: number[] = [];

        const found = await states(folder).at(['base', 'one', 'two', 'three'], async (database, start) => {
            from.push(start);
            await database.send('create table review (id bigint)');
            return undefined;
        });

        expect(from).toEqual([1]);
        expect('database' in found && found.from).toBe('built');
        expect('database' in found && await tables(found.database)).toEqual(['customer', 'orders', 'review']);
    });

    test('without a state on the way the builder gets a new database, and is told so', async () => {
        const kept = states(temporaryFolder());
        await kept.at(['other'], building('create table orders (id bigint)'));
        const from: number[] = [];

        const found = await kept.at(['base', 'one'], async (database, start) => {
            from.push(start);
            await database.send('create table customer (id bigint)');
            return undefined;
        });

        expect(from).toEqual([-1]);
        expect('database' in found && await tables(found.database)).toEqual(['customer']);
    });

    test('a database in memory that could not go on is closed: it is at no state any more, and the state before comes back from the disk', async () => {
        const kept = states(temporaryFolder());
        const first = await kept.at(['base'], building('create table orders (id bigint)'));

        const failed = await kept.at(['base', 'one'], async database => {
            await database.send('create table half (id bigint)');
            return 'the part add fails';
        });
        const back = await kept.at(['base'], building('create table never (id bigint)'));

        expect(failed).toEqual({ failed: 'the part add fails' });
        expect('database' in first && await tables(first.database).catch(() => 'closed')).toBe('closed');
        expect('database' in back && back.from).toBe('disk');
        expect('database' in back && await tables(back.database)).toEqual(['orders']);
    });

    test('the builder can keep a state on the way: a later build starts from it', async () => {
        const folder = temporaryFolder();
        await states(folder).at(['base', 'one'], async (database, _start, keep) => {
            await database.send('create table orders (id bigint)');
            await keep(0);
            await database.send('create table customer (id bigint)');
            return undefined;
        });

        const found = await states(folder).at(['base'], building('create table never (id bigint)'));

        expect('database' in found && found.from).toBe('disk');
        expect('database' in found && await tables(found.database)).toEqual(['orders']);
    });

    test('a state that cannot be built says why, is not kept, and is not tried again for the same key', async () => {
        const folder = temporaryFolder();
        const kept = states(folder);
        let tries = 0;
        const failing = () => {
            tries++;
            return Promise.resolve('the baseline 1.0.0 has no ledger');
        };

        expect(await kept.at(['k1'], failing)).toEqual({ failed: 'the baseline 1.0.0 has no ledger' });
        expect(await kept.at(['k1'], failing)).toEqual({ failed: 'the baseline 1.0.0 has no ledger' });
        expect(tries).toBe(1);
        expect(fs.readdirSync(folder).filter(file => file.startsWith('k1'))).toEqual([]);
        // A second start tries again: the reason may be gone.
        expect(await states(folder).at(['k1'], building('create table orders (id bigint)'))).toMatchObject({ from: 'built' });
    });

    test('a defect while a state is built is passed on, and its database is closed', async () => {
        const kept = states(temporaryFolder());
        let built: Database | undefined;

        await expect(kept.at(['k1'], database => {
            built = database;
            return Promise.reject(new Error('a defect'));
        })).rejects.toThrow('a defect');

        expect(await tables(built!).catch(() => 'closed')).toBe('closed');
        expect(await kept.at(['k1'], building('create table orders (id bigint)'))).toMatchObject({ from: 'built' });
    });

    test('files that are no database are not used: the state is built, and its files take their place', async () => {
        const folder = temporaryFolder();
        await states(folder).at(['k1'], building('create table orders (id bigint)'));
        const [file] = fs.readdirSync(folder).filter(name => name.startsWith('k1'));
        fs.writeFileSync(path.join(folder, file), 'no database');

        const found = await states(folder).at(['k1'], building('create table customer (id bigint)'));

        expect('database' in found && found.from).toBe('built');
        expect('database' in found && await tables(found.database)).toEqual(['customer']);
        const third = await states(folder).at(['k1'], building('create table never (id bigint)'));
        expect('database' in third && third.from).toBe('disk');
        expect('database' in third && await tables(third.database)).toEqual(['customer']);
    });

    test('the folder keeps itself out of git, and holds the newest states only', async () => {
        const folder = path.join(temporaryFolder(), '.migace', 'state');
        const kept = states(folder, 2);
        for (const key of ['k1', 'k2', 'k3']) {
            await kept.at([key], building('create table orders (id bigint)'));
            // The file system counts in milliseconds.
            await new Promise(resolve => setTimeout(resolve, 20));
        }

        expect(fs.readFileSync(path.join(folder, '.gitignore'), 'utf8')).toBe('*\n');
        expect(fs.readdirSync(folder).sort()).toEqual(['.gitignore', 'k2.state', 'k3.state']);
    });

    test('a state that is used again is a new one: the state that nobody used goes first', async () => {
        const folder = temporaryFolder();
        const kept = states(folder, 2);
        const pause = () => new Promise(resolve => setTimeout(resolve, 20));
        await kept.at(['k1'], building('create table orders (id bigint)'));
        await pause();
        await kept.at(['k2'], building('create table orders (id bigint)'));
        await pause();

        await kept.at(['k1'], building('create table never (id bigint)'));
        await pause();
        await kept.at(['k3'], building('create table orders (id bigint)'));

        expect(fs.readdirSync(folder).filter(name => name.endsWith('.state')).sort()).toEqual(['k1.state', 'k3.state']);
    });

    test('the database that was built is closed when the editor ends', async () => {
        const kept = states(temporaryFolder());
        const built = await kept.at(['k1'], building('create table orders (id bigint)'));

        await kept.close();

        expect('database' in built && await tables(built.database).catch(() => 'closed')).toBe('closed');
    });
});

describe('The key of a state', () => {
    test('is the same for the same things, another for any other thing, and a name of a file', () => {
        expect(keyOf(['1.0.0', ['create table a ()'], 'x'])).toBe(keyOf(['1.0.0', ['create table a ()'], 'x']));
        expect(keyOf(['1.0.0', ['create table a ()'], 'x'])).not.toBe(keyOf(['1.0.0', ['create table a ()'], 'y']));
        expect(keyOf(['1.0.0'])).toMatch(/^[0-9a-f]{32}$/);
    });
});
