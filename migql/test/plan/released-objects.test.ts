import { fileURLToPath } from 'node:url';
import { loadModule } from 'libpg-query';
import { beforeAll, describe, expect, test } from 'vitest';
import { definitionsOf, releaseObjectsOf, schemaOfRelease } from '../../generators/postgresql/released-objects.js';
import { readSchemaFolder } from '../../generators/postgresql/schema-folder.js';
import { readReleaseFile, type ReleaseFile, shortChecksum, writeReleaseFile } from '../../src/releases/release-file.js';
import { lines } from '../support.js';
import { folderWith } from './project-folder.js';

beforeAll(() => loadModule());

const BOOKSHOP_SCHEMA = fileURLToPath(new URL('../../../examples/bookshop/schema', import.meta.url));

/** The objects after they were written into a release file and read from it again. */
function throughAReleaseFile(folder: string) {
    const objects = releaseObjectsOf(readSchemaFolder(folder).objects);
    const { file, problems } = readReleaseFile(writeReleaseFile({ release: '1.2.0', date: '2026-03-20', basedOn: [], snippets: new Map(), changed: new Map(), objects }));
    expect(problems).toEqual([]);
    const schema = schemaOfRelease(file!)!;
    expect(schema).toMatchObject({ install: [], extensions: [], problems: [] });
    return schema.objects;
}

// M7.11 choice 3, M7.11-AC-06
describe('The views, functions, procedures and triggers of a release', () => {
    test('are recorded with their kind, with the name that tells them apart, and with their statement and what belongs to it', () => {
        const folder = folderWith({ '10.sql': lines(
            '-- Adds one.', 'create function f(a integer) returns integer language sql as $$ select a + 1 $$;',
            'create function f(a text) returns text language sql as $$ select a $$;',
            'create table t (id bigint);',
            'create view v as select id from t;',
            "comment on view v is 'The ids; all of them';",
            'grant select on v to public;',
            'create function touch() returns trigger language plpgsql as $$ begin return new; end $$;',
            'create trigger trg before insert on t for each row execute function touch();',
        ) });

        expect(releaseObjectsOf(readSchemaFolder(folder).objects)).toEqual([
            { kind: 'function', name: 'f(integer)', statement: '-- Adds one.\ncreate function f(a integer) returns integer language sql as $$ select a + 1 $$' },
            { kind: 'function', name: 'f(text)', statement: 'create function f(a text) returns text language sql as $$ select a $$' },
            { kind: 'view', name: 'v', statement: "create view v as select id from t;\n\ncomment on view v is 'The ids; all of them';\n\ngrant select on v to public" },
            { kind: 'function', name: 'touch()', statement: 'create function touch() returns trigger language plpgsql as $$ begin return new; end $$' },
            { kind: 'trigger', name: 'trg on t', statement: 'create trigger trg before insert on t for each row execute function touch()' },
        ]);
    });

    test('come back from a release file as schema/ had them: the same statements, checksums, comments and grants, in the same order', () => {
        const objects = readSchemaFolder(BOOKSHOP_SCHEMA).objects;

        const read = throughAReleaseFile(BOOKSHOP_SCHEMA);

        expect(read.map(({ kind, name, identity, table, sql, checksum, extras }) => ({ kind, name, identity, table, sql, checksum, extras })))
            .toEqual(objects.map(({ kind, name, identity, table, sql, checksum, extras }) => ({ kind, name, identity, table, sql, checksum, extras })));
        expect(read.length).toBeGreaterThan(4);
        expect(read.some(object => object.extras.length > 0)).toBe(true);
    });

    test('say where they come from: the release, and the number of the object in its list', () => {
        const read = throughAReleaseFile(BOOKSHOP_SCHEMA);

        expect(read.slice(0, 2).map(object => `${object.file}:${object.line}`)).toEqual(['release 1.2.0, object 1:1', 'release 1.2.0, object 2:1']);
    });

    test('of a release file of the form before are not known', () => {
        expect(schemaOfRelease({ release: '1.0.0', date: '2026-03-20', basedOn: [], snippets: new Map(), changed: new Map() })).toBeUndefined();
    });

    test('that a trigger replaces in the phase finish keep that', () => {
        const folder = folderWith({ '10.sql': lines('create table t (id bigint);', 'create function touch() returns trigger language plpgsql as $$ begin return new; end $$;',
            '-- @migace phase finish', 'create trigger trg before insert on t for each row execute function touch();') });

        expect(throughAReleaseFile(folder).map(object => object.phase)).toEqual([undefined, 'finish']);
    });
});

// M7.15-AC-05
describe('The digests of the definitions of a release, which the proof of rolling upgrades compares', () => {
    const folder = () => folderWith({ '10.sql': lines(
        'create table t (id bigint);',
        'create view v as select id from t;',
        'create function f(a integer) returns integer language sql as $$ select a + 1 $$;',
        'create procedure p() language sql as $$ delete from t $$;',
        'create function tf() returns trigger language plpgsql as $$ begin return new; end $$;',
        'create trigger trg before insert on t for each row execute function tf();',
    ) });
    const release = (more: Partial<ReleaseFile>): ReleaseFile => ({ release: '1.2.0', date: '2026-03-20', basedOn: [], snippets: new Map(), changed: new Map(), ...more });

    test('are those that the file records under "definitions"', () => {
        const definitions = new Map([['view v', 'v1:9f3e21ab77c0']]);

        expect(definitionsOf(release({ definitions, objects: releaseObjectsOf(readSchemaFolder(folder()).objects) }))).toBe(definitions);
    });

    test('follow from the objects of a file that records none: what "mig release" writes with rolling upgrades, for every view, function and procedure and for no trigger', () => {
        const { objects } = readSchemaFolder(folder());

        expect(definitionsOf(release({ objects: releaseObjectsOf(objects) }))).toEqual(new Map([
            ['view v', shortChecksum(objects[0].checksum)], ['function f(integer)', shortChecksum(objects[1].checksum)],
            ['procedure p()', shortChecksum(objects[2].checksum)], ['function tf()', shortChecksum(objects[3].checksum)],
        ]));
    });

    test('are not known for a file of the form before that records none', () => {
        expect(definitionsOf(release({}))).toBeUndefined();
    });
});
