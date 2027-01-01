import { loadModule } from 'libpg-query';
import { beforeAll, describe, expect, test } from 'vitest';
import { compileProject } from '../../generators/postgresql/plan.js';
import { loadProject } from '../../src/project.js';
import { projectWith } from './project-folder.js';

beforeAll(() => loadModule());

const findingsOf = async (...lines: string[]) => (await compileProject(await loadProject(projectWith({ '20260302-0900-a': ['parts:', '  - p:', ...lines.map(line => `      ${line}`)] }))))
    .findings.map(each => each.message);

// M7.39-AC-07: a timestamp becomes a timestamptz with the zone of the run, and nobody can tell later which rows were shifted.
describe('A part of MigQL that gives a column a time with or without a zone, and says no conversion', () => {
    test.each([
        ['timestamptz', 'timestamp with time zone'],
        ['timestamp with time zone', 'timestamp with time zone'],
        ['timestamp(3) with time zone', 'timestamp with time zone'],
        ['timestamp', 'timestamp without time zone'],
        ['timestamp without time zone', 'timestamp without time zone'],
    ])('is a warning of the build that names the zone of a run and the way to say another: type %s', async (written, called) => {
        expect(await findingsOf(`do: alter table orders alter column created_at type ${written}`)).toEqual([
            `the column orders.created_at becomes a ${called}, and the part says no conversion. Where the column changes between a time without a zone and a time with one, `
            + 'PostgreSQL converts with the time zone of the run: UTC, or the one of postgresql.time-zone. If the times were written in another zone, say so in a native part: '
            + "alter table orders alter column created_at type … using created_at at time zone '<zone>'.",
        ]);
    });

    test('is none with a conversion, for another type, and in native SQL, which the author wrote as it is meant', async () => {
        expect(await findingsOf('do: alter table orders alter column created_at type timestamptz using created_at + days(1)')).toEqual([]);
        expect(await findingsOf('do: alter table orders alter column created_at type date')).toEqual([]);
        expect(await findingsOf('do: alter table orders alter column total type bigint')).toEqual([]);
        expect(await findingsOf('native:', "  postgresql: alter table orders alter column created_at type timestamptz")).toEqual([]);
    });
});
