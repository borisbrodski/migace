import { describe, expect, test } from 'vitest';
import { BUILT_IN_FUNCTIONS } from '../../generators/postgresql/built-in-functions.js';
import { builtInFunctions } from '../../generators/postgresql/calls.js';
import { useServer } from './support.js';

const { rows } = useServer();

// M4.8-AC-11
describe('The committed list of the functions that come with PostgreSQL', () => {
    test('has no name that the server does not have, for the version of the server or the next lower one with a list', async () => {
        const [{ version }] = await rows('postgres', "select current_setting('server_version_num')::integer / 10000 as version");
        const names = new Set((await rows('postgres', "select distinct proname from pg_proc where pronamespace = 'pg_catalog'::regnamespace")).map(row => String(row.proname)));
        const list = builtInFunctions(Number(version));

        expect([...list.names].filter(name => !names.has(name))).toEqual([]);
        if (Number(version) in BUILT_IN_FUNCTIONS) {
            expect([...names].filter(name => !list.names.has(name))).toEqual([]);
        }
    });
});
