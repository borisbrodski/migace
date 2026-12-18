import { describe, expect, test } from 'vitest';
import { BUILT_IN_FUNCTIONS, WRITTEN_FROM } from '../../generators/postgresql/built-in-functions.js';
import { problemOfList } from '../list-of-server.js';
import { useServer } from './support.js';

const { rows } = useServer();

// M4.8-AC-11, M6.5-AC-04
describe('The committed list of the functions that come with PostgreSQL', () => {
    test('has the names of the server, for the version of the server', async () => {
        const [{ version }] = await rows('postgres', 'select version() as version');
        const names = (await rows('postgres', "select distinct proname from pg_proc where pronamespace = 'pg_catalog'::regnamespace")).map(row => String(row.proname));

        expect(problemOfList(String(version), names, BUILT_IN_FUNCTIONS, WRITTEN_FROM)).toBeUndefined();
    });
});
