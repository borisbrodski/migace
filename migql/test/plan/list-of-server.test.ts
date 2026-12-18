import { describe, expect, test } from 'vitest';
import { problemOfList } from '../list-of-server.js';

const LISTS = { 16: ['abs', 'any_value', 'upper'] };
const FROM = { 16: '16.16' };
const PGDG = 'PostgreSQL 16.16 (Ubuntu 16.16-1.pgdg22.04+1) on x86_64-pc-linux-gnu';
const check = (version: string, names: string[]) => problemOfList(version, names, LISTS, FROM);

describe('The list of the functions of a version, compared with a server of that version', () => {
    test('is right when both have the same names', () => {
        expect(check(PGDG, ['upper', 'abs', 'any_value'])).toBeUndefined();
    });

    // M6.5-AC-04
    test('is a problem when it has a name that the server lacks: the message says that the server may be a build of a distributor, and names it', () => {
        expect(check('PostgreSQL 16.16 (Distro 16.16-3) on x86_64', ['abs', 'upper'])).toBe(
            'The list of PostgreSQL 16, written from 16.16, has names that this server lacks: any_value. ' +
            'The server may be a build of a distributor, not of the PostgreSQL project. It says: PostgreSQL 16.16 (Distro 16.16-3) on x86_64');
        expect(check('PostgreSQL 16.17 on x86_64', ['abs', 'upper'])).toContain('has names that this server lacks: any_value.');
    });

    test('is a problem when the server has a name that it lacks: the lists are written again', () => {
        expect(check('PostgreSQL 16.17 on x86_64', ['abs', 'any_value', 'upper', 'newer'])).toBe(
            'This server has names that the list of PostgreSQL 16, written from 16.16, lacks: newer. ' +
            'Write the lists again: node tools/postgresql-functions.mjs. It says: PostgreSQL 16.17 on x86_64');
    });

    test('may have names that an older minor release lacks: a minor release can add a function', () => {
        expect(check('PostgreSQL 16.15 on x86_64', ['abs', 'upper'])).toBeUndefined();
        expect(check('PostgreSQL 16.15 on x86_64', ['abs', 'upper', 'unknown'])).toContain('This server has names that the list of PostgreSQL 16, written from 16.16, lacks: unknown.');
    });

    test('is not compared with a server of a version that has no list', () => {
        expect(check('PostgreSQL 19.1 on x86_64', ['abs'])).toBeUndefined();
        expect(check('PostgreSQL 19beta1 on x86_64', ['abs'])).toBeUndefined();
    });
});
